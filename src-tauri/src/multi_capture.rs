use std::collections::{BTreeMap, VecDeque};
use std::sync::{Arc, Mutex};

use chrono::{DateTime, Duration, Utc};
use sonora_fft::pffft::{FftType, Pffft, PffftBuffer};

use crate::live_capture::{
    AudioFrame, AudioInputBackend, AudioInputConfig, LiveCaptureError, LiveCaptureRuntime,
};
use crate::settings::{MicrophoneSlot, same_physical_input};
use crate::voice_leveling::AudioFrameProcessor;

pub const MICROPHONE_MIX_REORDER_MS: u64 = 100;
pub const MICROPHONE_MIX_BUFFER_MS: u64 = 220;
/// Below this level a microphone hears nobody.
const SPEECH_MIN_RMS: f32 = 0.004;
const DELAY_ANALYSIS_RATE_HZ: u32 = 16_000;
/// Half a second at that rate, longer than any delay and the echo of a room.
const DELAY_WINDOW: usize = 8_192;
const DELAY_STEP: usize = DELAY_WINDOW / 4;
const DELAY_MAX_MS: u64 = 200;
/// Steps with sound that the delay is taken from: about two seconds.
const DELAY_MEMORY_STEPS: f32 = 16.0;
/// Steps with sound before anything is said about the two microphones.
const DELAY_MIN_STEPS: u32 = 4;
/// A gap in one input after which its delay is found out anew. Shorter ones are
/// lost callbacks, longer ones may be a new connection.
const DELAY_MAX_GAP_MS: u64 = 100;
/// The range of a voice, without the hum of a room.
const VOICE_HZ: (f32, f32) = (200.0, 7_000.0);
/// How far a delay has to stand out from every other one. In simulated rooms, a
/// reflection never led by more than 1.77.
const DELAY_CLEAR_LEAD: f32 = 1.8;
/// Height of the best delay over the average one. Two people in two rooms stay
/// below the first value, one voice in any room is above it. Past the second
/// one, the microphones have something in common after all.
const SEPARATE_PROMINENCE: (f32, f32) = (5.3, 7.5);
const BLEND_CROSSFADE_MS: u64 = 20;
/// Hears a word before it is played, so that its first sound is kept.
const BLEND_LOOKAHEAD_MS: u64 = 20;
const BLEND_RELEASE_MS: u64 = 200;
const PRIORITY_CROSSFADE_MS: u64 = 50;
const PRIORITY_WINDOW_MS: u64 = 100;
/// Windows the other microphone has to stay better. Longer than one voice can
/// take to reach both microphones, a wireless one included.
const PRIORITY_SWITCH_WINDOWS: u8 = 4;
const PRIORITY_SWITCH_RATIO: f32 = 1.5;
/// Windows back to the best sound of the selected microphone, so that a word
/// fading out there first does not count against it.
const PRIORITY_RECENT_WINDOWS: usize = 3;
/// Below this share of its own speech, a microphone hears only the room.
const PRIORITY_SPEECH_RATIO: f32 = 0.4;
/// One decibel per second, so that a voice that became quieter counts again. In
/// a long pause, background noise comes to count as well.
const PRIORITY_SPEECH_DECAY: f32 = 0.988_6;
const TIMELINE_JITTER_TOLERANCE_MS: u64 = 20;
/// Callbacks come this much early or late without the clocks running apart.
const TIMELINE_DRIFT_TOLERANCE_MS: u64 = 4;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum MicrophoneMixMode {
    #[default]
    Merge,
    Priority,
}

#[derive(Debug, Clone, Copy, Default)]
struct PendingMixSample {
    primary: Option<f32>,
    secondary: Option<f32>,
}

/// What the two microphones have in common.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
enum SharedSound {
    /// Too little or too unclear to mix them without an echo.
    #[default]
    Unknown,
    /// Each hears its own people.
    Separate,
    /// The secondary hears the same voices this many samples later. The sign is
    /// negative when it is wired the other way round.
    Delayed { samples: i64, sign: f32 },
}

/// Finds out how much later the secondary microphone hears the same voices. A
/// wireless link alone takes some 50 ms. Two microphones never record the same
/// waveform, so single moments say little; several seconds together do.
#[derive(Debug, Default)]
struct DelayTracker {
    partial: [f32; 2],
    partial_samples: usize,
    missing_samples: usize,
    /// Both inputs at the analysis rate, up to one window long.
    history: [Vec<f32>; 2],
    spectra: Option<SharedSpectrum>,
    heard_steps: u32,
    shared: SharedSound,
}

/// Compares two sounds at every delay at once. All pitches count the same: the
/// loud ones of a voice repeat every few milliseconds and look like a delay.
#[derive(Debug)]
struct SharedSpectrum {
    fft: Pffft,
    time: PffftBuffer,
    bins: [PffftBuffer; 2],
    cross: Vec<[f32; 2]>,
    power: Vec<[f32; 2]>,
}

impl SharedSpectrum {
    fn new() -> Self {
        let fft = Pffft::new(DELAY_WINDOW, FftType::Real);
        let buffer = || fft.create_buffer();
        Self {
            time: buffer(),
            bins: [buffer(), buffer()],
            cross: vec![[0.0; 2]; DELAY_WINDOW / 2],
            power: vec![[0.0; 2]; DELAY_WINDOW / 2],
            fft,
        }
    }

    fn add(&mut self, sounds: &[Vec<f32>; 2]) {
        for (sound, bins) in sounds.iter().zip(&mut self.bins) {
            for (index, (value, sample)) in
                self.time.as_mut_slice().iter_mut().zip(sound).enumerate()
            {
                let turn = std::f32::consts::TAU * index as f32 / DELAY_WINDOW as f32;
                *value = sample * (0.5 - 0.5 * turn.cos());
            }
            self.fft.forward(&self.time, bins, true);
        }
        let keep = 1.0 - 1.0 / DELAY_MEMORY_STEPS;
        // The real and the imaginary part of each pitch. The first pair holds the
        // lowest and the highest one, neither of them a voice.
        let [primary, secondary] =
            [&self.bins[0], &self.bins[1]].map(|bins| bins.as_slice().as_chunks::<2>().0);
        let pitches = primary.iter().zip(secondary);
        for (index, (a, b)) in pitches.enumerate().skip(1) {
            let (cross, power) = (&mut self.cross[index], &mut self.power[index]);
            cross[0] = cross[0] * keep + a[0] * b[0] + a[1] * b[1];
            cross[1] = cross[1] * keep + a[0] * b[1] - a[1] * b[0];
            power[0] = power[0] * keep + a[0] * a[0] + a[1] * a[1];
            power[1] = power[1] * keep + b[0] * b[0] + b[1] * b[1];
        }
    }

    /// How alike the sounds are when the second one is this many samples later.
    /// Negative delays count from the end.
    fn likeness(&mut self, rate: u32) -> &[f32] {
        let bins = self.bins[0].as_mut_slice();
        bins.fill(0.0);
        for (index, bin) in bins.as_chunks_mut::<2>().0.iter_mut().enumerate().skip(1) {
            let pitch = index as f32 * rate as f32 / DELAY_WINDOW as f32;
            let scale = (self.power[index][0] * self.power[index][1]).sqrt();
            if (VOICE_HZ.0..VOICE_HZ.1).contains(&pitch) && scale > 0.0 {
                bin[0] = self.cross[index][0] / scale;
                bin[1] = self.cross[index][1] / scale;
            }
        }
        self.fft.backward(&self.bins[0], &mut self.time, true);
        self.time.as_slice()
    }
}

impl DelayTracker {
    fn observe(&mut self, samples: &[PendingMixSample], sample_rate: u32) -> SharedSound {
        let stride = (sample_rate / DELAY_ANALYSIS_RATE_HZ).max(1) as usize;
        for sample in samples {
            let (Some(primary), Some(secondary)) = (sample.primary, sample.secondary) else {
                self.missing_samples += 1;
                if self.missing_samples > duration_samples(sample_rate, DELAY_MAX_GAP_MS) {
                    *self = Self {
                        missing_samples: self.missing_samples,
                        ..Self::default()
                    };
                }
                continue;
            };
            self.missing_samples = 0;
            self.partial[0] += primary;
            self.partial[1] += secondary;
            self.partial_samples += 1;
            if self.partial_samples < stride {
                continue;
            }
            for (history, sum) in self.history.iter_mut().zip(&mut self.partial) {
                history.push(std::mem::take(sum) / stride as f32);
            }
            self.partial_samples = 0;
            if self.history[0].len() == DELAY_WINDOW {
                self.finish_step(sample_rate / stride as u32, stride);
                for history in &mut self.history {
                    history.drain(..DELAY_STEP);
                }
            }
        }
        self.shared
    }

    fn finish_step(&mut self, rate: u32, stride: usize) {
        let newest =
            |history: &Vec<f32>| slot_rms(history[DELAY_WINDOW - DELAY_STEP..].iter().copied());
        if newest(&self.history[0]).max(newest(&self.history[1])) < SPEECH_MIN_RMS {
            return;
        }
        self.heard_steps += 1;
        let spectra = self.spectra.get_or_insert_with(SharedSpectrum::new);
        spectra.add(&self.history);
        if self.heard_steps < DELAY_MIN_STEPS {
            return;
        }
        let likeness = spectra.likeness(rate);
        let strength = |delay: i64| likeness[delay.rem_euclid(DELAY_WINDOW as i64) as usize].abs();
        let longest = duration_samples(rate, DELAY_MAX_MS) as i64;
        let best = (-longest..=longest)
            .max_by(|left, right| strength(*left).total_cmp(&strength(*right)))
            .expect("at least one delay");
        // Delays of the same peak, three milliseconds to each side.
        let near = duration_samples(rate, 3) as i64;
        // Two people in one room have a delay each, so the one that is known
        // does not make the other one doubtful.
        let known = match self.shared {
            SharedSound::Delayed { samples, .. } => samples / stride as i64,
            _ => best,
        };
        let second = (-longest..=longest)
            .filter(|delay| (delay - best).abs() > near && (delay - known).abs() > near)
            .map(strength)
            .fold(f32::MIN_POSITIVE, f32::max);
        let average = slot_rms((-longest..=longest).map(strength)).max(f32::MIN_POSITIVE);
        let clear = strength(best) >= second * DELAY_CLEAR_LEAD;
        let prominence = strength(best) / average;
        // The true delay lies between two samples of the analysis.
        let (before, peak, after) = (strength(best - 1), strength(best), strength(best + 1));
        let bend = before - 2.0 * peak + after;
        let offset = if bend < 0.0 {
            0.5 * (before - after) / bend
        } else {
            0.0
        };
        let samples = ((best as f32 + offset) * stride as f32).round() as i64;
        let sign = likeness[best.rem_euclid(DELAY_WINDOW as i64) as usize].signum();
        let found = SharedSound::Delayed { samples, sign };
        match self.shared {
            SharedSound::Delayed {
                samples: known,
                sign: known_sign,
            } if sign == known_sign && samples.abs_diff(known) as i64 <= near * stride as i64 => {
                let change = samples.abs_diff(known) as usize;
                // Follows two clocks that drift apart, not the noise.
                if change * 3 > stride && (clear || change <= near as usize * stride / 6) {
                    self.shared = found;
                }
            }
            _ if clear => self.shared = found,
            SharedSound::Separate if prominence < SEPARATE_PROMINENCE.1 => {}
            _ if prominence < SEPARATE_PROMINENCE.0 => self.shared = SharedSound::Separate,
            // A delay that nobody has any more would be an echo.
            _ => self.shared = SharedSound::Unknown,
        }
    }
}

/// Mixes both microphones by how loud each one is, so a voice is taken from
/// where it is heard, and two people who talk at once are both kept.
#[derive(Debug)]
struct Blend {
    delays: DelayTracker,
    shared: SharedSound,
    /// Where the secondary is read, and where it was before the last change.
    shift: (i64, f32),
    old_shift: (i64, f32),
    shift_fade: usize,
    power: [f32; 2],
}

impl Default for Blend {
    fn default() -> Self {
        Self {
            delays: DelayTracker::default(),
            shared: SharedSound::default(),
            shift: (0, 1.0),
            old_shift: (0, 1.0),
            shift_fade: 0,
            power: [0.0; 2],
        }
    }
}

impl Blend {
    fn observe(&mut self, samples: &[PendingMixSample], sample_rate: u32, both_active: bool) {
        self.shared = self.delays.observe(samples, sample_rate);
        let shift = match self.shared {
            // Alone, a microphone is played as it arrives, with no later sound to read.
            _ if !both_active => (0, 1.0),
            SharedSound::Delayed { samples, sign } => (samples, sign),
            _ => self.shift,
        };
        if shift != self.shift && self.shift_fade == 0 {
            self.old_shift = self.shift;
            self.shift = shift;
            self.shift_fade = duration_samples(sample_rate, PRIORITY_CROSSFADE_MS);
        }
    }
}

/// Picks the microphone that hears the voice better and stays with it. The same
/// words reach the two microphones at different times, so every change repeats
/// or drops a piece of sound, and changes within a sentence sound like an echo.
#[derive(Debug, Default)]
struct PrioritySignalTracker {
    selected_slot: Option<MicrophoneSlot>,
    window: Vec<PendingMixSample>,
    recent_qualities: VecDeque<[f32; 2]>,
    speech_quality: [f32; 2],
    better_windows: u8,
}

impl PrioritySignalTracker {
    /// The frames follow the buffers of the devices, so the comparison keeps its
    /// own windows: a few milliseconds only tell which microphone heard a
    /// syllable first.
    fn observe(
        &mut self,
        pending: &[PendingMixSample],
        sample_rate: u32,
    ) -> Option<MicrophoneSlot> {
        let mut window = std::mem::take(&mut self.window);
        window.extend_from_slice(pending);
        if self
            .selected_slot
            .is_none_or(|slot| self.speech_quality[slot as usize] < SPEECH_MIN_RMS)
        {
            self.choose_first(slot_qualities(&window));
        }
        let windows = window.chunks_exact(duration_samples(sample_rate, PRIORITY_WINDOW_MS));
        let rest = windows.remainder().to_vec();
        for window in windows {
            self.compare(slot_qualities(window));
        }
        self.window = rest;
        self.selected_slot
    }

    /// Free to change until the chosen microphone has heard more than noise.
    fn choose_first(&mut self, [primary, secondary]: [f32; 2]) {
        let best = primary.max(secondary);
        if best == f32::NEG_INFINITY || (self.selected_slot.is_some() && best < SPEECH_MIN_RMS) {
            return;
        }
        self.selected_slot = Some(if secondary > primary {
            MicrophoneSlot::Secondary
        } else {
            MicrophoneSlot::Primary
        });
        self.speech_quality = [primary.max(0.0), secondary.max(0.0)];
    }

    fn compare(&mut self, qualities: [f32; 2]) {
        self.recent_qualities.push_front(qualities);
        self.recent_qualities.truncate(PRIORITY_RECENT_WINDOWS);
        for (slot, speech) in self.speech_quality.iter_mut().enumerate() {
            // A bump is louder than speech, but it does not last.
            let lasting = self
                .recent_qualities
                .iter()
                .map(|qualities| qualities[slot])
                .fold(f32::INFINITY, f32::min);
            // Speech stays speech in the longest pause.
            let heard = speech.min(SPEECH_MIN_RMS);
            *speech = (*speech * PRIORITY_SPEECH_DECAY).max(lasting).max(heard);
        }
        let Some(selected) = self.selected_slot else {
            return;
        };
        let other = match selected {
            MicrophoneSlot::Primary => MicrophoneSlot::Secondary,
            MicrophoneSlot::Secondary => MicrophoneSlot::Primary,
        };
        let quality = qualities[other as usize];
        // A pause tells nothing about who hears the voice better. Without this,
        // the microphone with more background noise would win every pause.
        if quality
            < (self.speech_quality[other as usize] * PRIORITY_SPEECH_RATIO).max(SPEECH_MIN_RMS)
        {
            return;
        }
        let selected_quality = self
            .recent_qualities
            .iter()
            .map(|qualities| qualities[selected as usize])
            .fold(0.0, f32::max);
        if quality <= selected_quality * PRIORITY_SWITCH_RATIO {
            self.better_windows = 0;
            return;
        }
        self.better_windows += 1;
        if self.better_windows == PRIORITY_SWITCH_WINDOWS {
            self.selected_slot = Some(other);
            self.better_windows = 0;
        }
    }
}

#[derive(Debug)]
pub struct MicrophoneMixer {
    mode: MicrophoneMixMode,
    target_sample_rate: u32,
    base_time: DateTime<Utc>,
    reorder_samples: i64,
    blend_ahead_samples: i64,
    pending: BTreeMap<i64, PendingMixSample>,
    latest_end_by_slot: BTreeMap<MicrophoneSlot, i64>,
    latest_capture_at_by_slot: BTreeMap<MicrophoneSlot, DateTime<Utc>>,
    resamplers: BTreeMap<MicrophoneSlot, StreamingMonoResampler>,
    last_active_slots: Vec<MicrophoneSlot>,
    next_output_sample: Option<i64>,
    blend: Blend,
    priority_signal: PrioritySignalTracker,
    primary_mix_weight: Option<f32>,
}

impl MicrophoneMixer {
    pub fn new(target_sample_rate: u32, base_time: DateTime<Utc>) -> Self {
        Self::with_mode(target_sample_rate, base_time, MicrophoneMixMode::Merge)
    }

    pub fn with_mode(
        target_sample_rate: u32,
        base_time: DateTime<Utc>,
        mode: MicrophoneMixMode,
    ) -> Self {
        assert!(target_sample_rate > 0, "mixer sample rate must be non-zero");
        let reorder_samples =
            ((target_sample_rate as u64 * MICROPHONE_MIX_REORDER_MS).div_ceil(1_000)) as i64;
        let blend_ahead_samples = duration_samples(target_sample_rate, MICROPHONE_MIX_BUFFER_MS);
        Self {
            mode,
            target_sample_rate,
            base_time,
            reorder_samples: reorder_samples.max(1),
            blend_ahead_samples: blend_ahead_samples as i64,
            pending: BTreeMap::new(),
            latest_end_by_slot: BTreeMap::new(),
            latest_capture_at_by_slot: BTreeMap::new(),
            resamplers: BTreeMap::new(),
            last_active_slots: Vec::new(),
            next_output_sample: None,
            blend: Blend::default(),
            priority_signal: PrioritySignalTracker::default(),
            primary_mix_weight: None,
        }
    }

    pub fn target_sample_rate(&self) -> u32 {
        self.target_sample_rate
    }

    pub fn push_frame(
        &mut self,
        slot: MicrophoneSlot,
        input_sample_rate: u32,
        frame: AudioFrame,
        active_slots: &[MicrophoneSlot],
    ) -> Vec<AudioFrame> {
        if frame.samples.is_empty() || input_sample_rate == 0 {
            return self.drain(active_slots);
        }
        let observed_end = self.timeline_sample(frame.captured_at);
        let input_duration = Duration::microseconds(
            (frame.samples.len() as u128 * 1_000_000 / input_sample_rate as u128) as i64,
        );
        let previous_capture = self.latest_capture_at_by_slot.get(&slot).copied();
        let jitter_us = (input_duration.num_microseconds().unwrap_or(i64::MAX) / 2)
            .clamp(1, TIMELINE_JITTER_TOLERANCE_MS as i64 * 1_000);
        let jitter_tolerance = Duration::microseconds(jitter_us);
        // Truly stale frames must not perturb the resampler phase or stream cursor.
        if self.next_output_sample.is_some_and(|floor| {
            observed_end <= floor
                && previous_capture
                    .is_none_or(|previous| frame.captured_at < previous - jitter_tolerance)
        }) {
            return self.drain(active_slots);
        }
        let previous_end = self.latest_end_by_slot.get(&slot).copied();
        let input_samples = (frame.samples.len() as u128 * self.target_sample_rate as u128
            / input_sample_rate as u128) as i64;
        let drift = previous_end.map_or(0, |end| observed_end - input_samples - end);
        let limit = |milliseconds| duration_samples(self.target_sample_rate, milliseconds) as i64;
        let contiguous = previous_capture.is_some_and(|end| {
            (frame.captured_at - input_duration - end).abs() <= jitter_tolerance
        }) && drift.abs() <= limit(TIMELINE_JITTER_TOLERANCE_MS);
        let drifted = contiguous && drift.abs() > limit(TIMELINE_DRIFT_TOLERANCE_MS);
        let resampler = self.resamplers.entry(slot).or_default();
        if !contiguous {
            resampler.reset();
        }
        let mut samples =
            resampler.process(&frame.samples, input_sample_rate, self.target_sample_rate);
        self.latest_capture_at_by_slot
            .insert(slot, frame.captured_at);
        if samples.is_empty() {
            return self.drain(active_slots);
        }
        // The clock of a device runs a little faster or slower than the timeline.
        // Following it in one jump would cut the recording, so a single sample is
        // repeated or left out where the sound moves least.
        if drifted {
            let steps = samples.windows(2).map(|pair| (pair[1] - pair[0]).abs());
            let flattest = steps
                .enumerate()
                .min_by(|left, right| left.1.total_cmp(&right.1))
                .map_or(0, |(index, _)| index);
            if drift > 0 {
                samples.insert(flattest, samples[flattest]);
            } else {
                samples.remove(flattest);
            }
        }

        // Callback scheduling jitter is not a hole in the captured PCM. Place
        // adjacent buffers by sample count; re-anchor only after a real gap.
        let start_sample = previous_end
            .filter(|_| contiguous)
            .unwrap_or_else(|| observed_end.saturating_sub(samples.len() as i64));
        let end_sample = start_sample.saturating_add(samples.len() as i64);
        let output_floor = *self.next_output_sample.get_or_insert(start_sample);
        for (offset, sample) in samples.into_iter().enumerate() {
            let index = start_sample.saturating_add(offset as i64);
            if index < output_floor {
                continue;
            }
            let pending = self.pending.entry(index).or_default();
            match slot {
                MicrophoneSlot::Primary => pending.primary = Some(sample),
                MicrophoneSlot::Secondary => pending.secondary = Some(sample),
            }
        }
        self.latest_end_by_slot
            .entry(slot)
            .and_modify(|latest| *latest = (*latest).max(end_sample))
            .or_insert(end_sample);

        self.drain(active_slots)
    }

    pub fn drain(&mut self, active_slots: &[MicrophoneSlot]) -> Vec<AudioFrame> {
        self.last_active_slots = active_slots.to_vec();
        if active_slots.is_empty() {
            return Vec::new();
        }
        let Some(latest_end) = self.latest_end_by_slot.values().copied().max() else {
            return Vec::new();
        };
        let all_active_seen = active_slots
            .iter()
            .all(|slot| self.latest_end_by_slot.contains_key(slot));
        let timeout_end = latest_end.saturating_sub(self.reorder_samples);
        let ready_end = if all_active_seen {
            let synchronized_end = active_slots
                .iter()
                .filter_map(|slot| self.latest_end_by_slot.get(slot))
                .copied()
                .min()
                .unwrap_or(latest_end);
            synchronized_end.max(timeout_end)
        } else {
            timeout_end
        };
        let ready_end = if self.mode == MicrophoneMixMode::Merge && active_slots.len() > 1 {
            ready_end.saturating_sub(self.blend_ahead_samples)
        } else {
            ready_end
        };
        self.emit_until(ready_end)
    }

    pub fn flush(&mut self) -> Vec<AudioFrame> {
        let pending_end = self
            .pending
            .last_key_value()
            .map(|(index, _)| index.saturating_add(1));
        let observed_end = self.latest_end_by_slot.values().copied().max();
        let Some(mut end_sample) = pending_end.into_iter().chain(observed_end).max() else {
            return Vec::new();
        };
        if self.last_active_slots.len() > 1 {
            let active_ends = self
                .last_active_slots
                .iter()
                .filter_map(|slot| self.latest_end_by_slot.get(slot).copied())
                .collect::<Vec<_>>();
            if active_ends.len() == self.last_active_slots.len() {
                let earliest_end = *active_ends.iter().min().expect("active ends are non-empty");
                let latest_end = *active_ends.iter().max().expect("active ends are non-empty");
                if latest_end.saturating_sub(earliest_end) <= self.reorder_samples {
                    end_sample = end_sample.min(earliest_end);
                }
            }
        }
        self.emit_until(end_sample)
    }

    fn timeline_sample(&self, captured_at: DateTime<Utc>) -> i64 {
        let elapsed_us = (captured_at - self.base_time)
            .num_microseconds()
            .unwrap_or(i64::MAX)
            .max(0);
        ((elapsed_us as f64 * self.target_sample_rate as f64) / 1_000_000.0).round() as i64
    }

    fn emit_until(&mut self, end_sample: i64) -> Vec<AudioFrame> {
        let Some(start_sample) = self.next_output_sample else {
            return Vec::new();
        };
        if end_sample <= start_sample {
            return Vec::new();
        }

        let ready = self
            .pending
            .range(start_sample..end_sample)
            .map(|(index, sample)| (*index, *sample))
            .collect::<Vec<_>>();
        self.next_output_sample = Some(end_sample);
        if ready.is_empty() {
            return Vec::new();
        }

        if self.mode == MicrophoneMixMode::Merge {
            let samples = ready.iter().map(|(_, sample)| *sample).collect::<Vec<_>>();
            self.blend.observe(
                &samples,
                self.target_sample_rate,
                self.last_active_slots.len() > 1,
            );
        }

        let mut frames = Vec::new();
        let mut group_start = ready[0].0;
        let mut group = Vec::with_capacity(ready.len());
        for (index, sample) in ready {
            if index != group_start + group.len() as i64 {
                frames.push(self.mixed_frame(group_start, &group));
                group_start = index;
                group.clear();
            }
            group.push(sample);
        }
        frames.push(self.mixed_frame(group_start, &group));
        // The blend reads the secondary up to this far behind the primary.
        let retain_from = end_sample.saturating_sub(self.blend_ahead_samples);
        self.pending.retain(|index, _| *index >= retain_from);
        frames
    }

    fn mixed_frame(&mut self, start_sample: i64, pending: &[PendingMixSample]) -> AudioFrame {
        let samples = match self.mode {
            MicrophoneMixMode::Merge => self.blended_samples(start_sample, pending),
            MicrophoneMixMode::Priority => self.prioritized_samples(pending),
        };
        let duration_ms =
            ((samples.len() as f64 / self.target_sample_rate as f64) * 1_000.0).round() as u64;
        let end_sample = start_sample + samples.len() as i64;
        let captured_at = self.base_time
            + Duration::microseconds(
                ((end_sample as i128 * 1_000_000) / self.target_sample_rate as i128)
                    .clamp(i64::MIN as i128, i64::MAX as i128) as i64,
            );
        AudioFrame {
            samples,
            duration_ms: duration_ms.max(1),
            captured_at,
        }
    }

    fn prioritized_samples(&mut self, pending: &[PendingMixSample]) -> Vec<f32> {
        let target_primary_weight = match self
            .priority_signal
            .observe(pending, self.target_sample_rate)
        {
            Some(MicrophoneSlot::Primary) => 1.0,
            Some(MicrophoneSlot::Secondary) => 0.0,
            None => {
                let primary = slot_rms(pending.iter().filter_map(|sample| sample.primary));
                let secondary = slot_rms(pending.iter().filter_map(|sample| sample.secondary));
                if primary + secondary > f32::EPSILON {
                    primary / (primary + secondary)
                } else {
                    0.5
                }
            }
        };
        let mut primary_weight = self.primary_mix_weight.unwrap_or(target_primary_weight);
        let step = 1.0 / duration_samples(self.target_sample_rate, PRIORITY_CROSSFADE_MS) as f32;
        let samples = pending
            .iter()
            .map(|sample| {
                mix_sample(
                    sample.primary,
                    sample.secondary,
                    &mut primary_weight,
                    target_primary_weight,
                    step,
                )
            })
            .collect();
        self.primary_mix_weight = Some(primary_weight);
        samples
    }

    /// One recording of everyone that either microphone hears. The secondary is
    /// moved to the time of the primary first, or a voice would be heard twice.
    fn blended_samples(&mut self, start_sample: i64, pending: &[PendingMixSample]) -> Vec<f32> {
        let rate = self.target_sample_rate;
        // Always listens, so that an old choice does not come back.
        let choice = self.priority_signal.observe(pending, rate);
        let only = choice.filter(|_| self.blend.shared == SharedSound::Unknown);
        let same_voices = matches!(self.blend.shared, SharedSound::Delayed { .. });
        let (step, attack, release) = (
            1.0 / duration_samples(rate, BLEND_CROSSFADE_MS) as f32,
            1.0 / duration_samples(rate, BLEND_CROSSFADE_MS / 4) as f32,
            1.0 / duration_samples(rate, BLEND_RELEASE_MS) as f32,
        );
        let fade_samples = duration_samples(rate, PRIORITY_CROSSFADE_MS);
        let ahead = duration_samples(rate, BLEND_LOOKAHEAD_MS) as i64;
        let blend = &mut self.blend;
        let (shift, old_shift) = (blend.shift, blend.old_shift);
        let first = start_sample + shift.0.min(old_shift.0).min(0);
        let last = start_sample + pending.len() as i64 + ahead + shift.0.max(old_shift.0).max(0);
        let mut window = vec![PendingMixSample::default(); (last - first) as usize];
        for (index, sample) in self.pending.range(first..last) {
            window[(index - first) as usize] = *sample;
        }
        let secondary_at = |index: i64, (samples, sign): (i64, f32)| {
            window[(index + samples - first) as usize]
                .secondary
                .map(|sample| sample * sign)
        };
        let mut primary_weight = self.primary_mix_weight;
        let samples = (start_sample..)
            .zip(pending)
            .map(|(index, sample)| {
                let secondary = match (secondary_at(index, old_shift), secondary_at(index, shift)) {
                    (Some(old), Some(new)) if blend.shift_fade > 0 => {
                        let old_weight = blend.shift_fade as f32 / fade_samples as f32;
                        Some(old * old_weight + new * (1.0 - old_weight))
                    }
                    (_, Some(new)) => Some(new),
                    (_, None) => None,
                };
                blend.shift_fade = blend.shift_fade.saturating_sub(1);
                let heard = [
                    window[(index + ahead - first) as usize].primary,
                    secondary_at(index + ahead, shift),
                ];
                for (power, heard) in blend.power.iter_mut().zip(heard) {
                    let now = heard.unwrap_or(0.0).powi(2);
                    *power += (now - *power) * if now > *power { attack } else { release };
                }
                let quiet = SPEECH_MIN_RMS * SPEECH_MIN_RMS;
                let target = match (heard, only) {
                    // Gone in a moment: fades out of it before it breaks off.
                    ([None, Some(_)], _) => 0.0,
                    ([Some(_), None], _) => 1.0,
                    (_, Some(MicrophoneSlot::Primary)) => 1.0,
                    (_, Some(MicrophoneSlot::Secondary)) => 0.0,
                    (_, None) => {
                        // A voice that both hear comes mostly from the closer
                        // one: for everyone else in the room, the delay is off.
                        let [primary, secondary] = blend
                            .power
                            .map(|power| (power + quiet).powi(if same_voices { 2 } else { 1 }));
                        primary / (primary + secondary)
                    }
                };
                mix_sample(
                    sample.primary,
                    secondary,
                    primary_weight.get_or_insert(target),
                    target,
                    step,
                )
            })
            .collect();
        self.primary_mix_weight = primary_weight;
        samples
    }
}

/// Moves `primary_weight` a step towards its target and mixes with it. The
/// weights add up to one, so equal sounds neither get louder nor clip.
fn mix_sample(
    primary: Option<f32>,
    secondary: Option<f32>,
    primary_weight: &mut f32,
    target: f32,
    step: f32,
) -> f32 {
    let (primary, secondary) = match (primary, secondary) {
        (Some(primary), Some(secondary)) => {
            *primary_weight = move_toward(*primary_weight, target, step);
            (primary, secondary)
        }
        (Some(primary), None) => {
            *primary_weight = 1.0;
            (primary, 0.0)
        }
        (None, Some(secondary)) => {
            *primary_weight = 0.0;
            (0.0, secondary)
        }
        (None, None) => (0.0, 0.0),
    };
    (primary * *primary_weight + secondary * (1.0 - *primary_weight)).clamp(-1.0, 1.0)
}

fn duration_samples(sample_rate: u32, duration_ms: u64) -> usize {
    ((u64::from(sample_rate) * duration_ms).div_ceil(1_000))
        .max(1)
        .min(usize::MAX as u64) as usize
}

fn move_toward(current: f32, target: f32, maximum_step: f32) -> f32 {
    if current < target {
        (current + maximum_step).min(target)
    } else {
        (current - maximum_step).max(target)
    }
}

#[derive(Debug, Default)]
struct StreamingMonoResampler {
    rates: (u32, u32),
    input_count: u64,
    output_count: u64,
    previous_sample: f32,
}

impl StreamingMonoResampler {
    fn reset(&mut self) {
        *self = Self::default();
    }

    fn process(&mut self, samples: &[f32], input_rate: u32, output_rate: u32) -> Vec<f32> {
        if samples.is_empty() || input_rate == 0 || output_rate == 0 {
            return Vec::new();
        }
        if self.rates != (input_rate, output_rate) {
            self.reset();
            self.rates = (input_rate, output_rate);
        }
        let start = self.input_count;
        self.input_count += samples.len() as u64;
        let end = (self.input_count as u128 * output_rate as u128 / input_rate as u128) as u64;
        let sample_at = |index: u64| {
            if index < start {
                self.previous_sample
            } else {
                samples[(index - start).min(samples.len() as u64 - 1) as usize]
            }
        };
        // Keep one input sample of interpolation history and an exact rational
        // phase across callbacks. Buffer size must never change pitch or length.
        let output = (self.output_count..end)
            .map(|index| {
                let position = (index as u128 + 1) * input_rate as u128;
                let whole = (position / output_rate as u128) as u64;
                if whole == 0 {
                    return if start == 0 {
                        samples[0]
                    } else {
                        self.previous_sample
                    };
                }
                let fraction = (position % output_rate as u128) as f32 / output_rate as f32;
                let left = sample_at(whole - 1);
                left + (sample_at(whole) - left) * fraction
            })
            .collect();
        self.output_count = end;
        self.previous_sample = *samples.last().expect("non-empty input");
        output
    }
}

fn slot_rms(samples: impl Iterator<Item = f32>) -> f32 {
    let (energy, count) = samples.fold((0.0_f64, 0_u64), |(energy, count), sample| {
        (energy + f64::from(sample) * f64::from(sample), count + 1)
    });
    if count == 0 {
        0.0
    } else {
        (energy / count as f64).sqrt() as f32
    }
}

fn slot_qualities(window: &[PendingMixSample]) -> [f32; 2] {
    [
        slot_quality(window.iter().filter_map(|sample| sample.primary)),
        slot_quality(window.iter().filter_map(|sample| sample.secondary)),
    ]
}

fn slot_quality(samples: impl Iterator<Item = f32>) -> f32 {
    let mut energy = 0.0_f64;
    let mut difference_energy = 0.0_f64;
    let mut previous = None;
    let mut count = 0_u64;
    let mut clipped = 0_u64;
    for sample in samples {
        if !sample.is_finite() {
            return f32::NEG_INFINITY;
        }
        let sample = sample.clamp(-1.0, 1.0);
        energy += f64::from(sample) * f64::from(sample);
        if let Some(previous) = previous {
            difference_energy += f64::from(sample - previous).powi(2);
        }
        previous = Some(sample);
        count += 1;
        if sample.abs() >= 0.98 {
            clipped += 1;
        }
    }
    if count == 0 {
        return f32::NEG_INFINITY;
    }
    let rms = (energy / count as f64).sqrt() as f32;
    if rms < SPEECH_MIN_RMS {
        return f32::NEG_INFINITY;
    }
    let clipping_ratio = clipped as f32 / count as f32;
    // RMS alone rewards loud broadband static. Penalize rapid sample changes
    // relative to signal energy, and clipping.
    let roughness = if count > 1 {
        (difference_energy * count as f64 / ((count - 1) as f64 * energy * 4.0)).clamp(0.0, 1.0)
            as f32
    } else {
        0.0
    };
    rms.min(0.5) * (1.0 - roughness * 2.0) - clipping_ratio * 2.0
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MicrophoneRuntimeDiagnostic {
    pub slot: MicrophoneSlot,
    pub running: bool,
    pub dropped_frame_count: u64,
    pub runtime_error: Option<String>,
}

type SlotCallback = Box<dyn FnMut(AudioFrame) + Send>;
type SlotFanout = Mutex<BTreeMap<MicrophoneSlot, SlotCallback>>;

struct OpenDevice<B: AudioInputBackend> {
    runtime: LiveCaptureRuntime<B>,
    device_id: String,
    core_audio_uid: Option<String>,
    sample_rate: u32,
    fanout: Arc<SlotFanout>,
}

pub struct MultiCaptureRuntime<B: AudioInputBackend + Default> {
    devices: BTreeMap<u64, OpenDevice<B>>,
    slot_device: BTreeMap<MicrophoneSlot, u64>,
    next_device_id: u64,
}

impl<B: AudioInputBackend + Default> Default for MultiCaptureRuntime<B> {
    fn default() -> Self {
        Self {
            devices: BTreeMap::new(),
            slot_device: BTreeMap::new(),
            next_device_id: 1,
        }
    }
}

impl<B: AudioInputBackend + Default> MultiCaptureRuntime<B> {
    /// Sample rate of the already-open capture for this physical device.
    /// A second slot uses this instead of opening the device again.
    pub fn open_device_sample_rate(&self, config: &AudioInputConfig) -> Option<u32> {
        let key = self.healthy_device_key(config)?;
        self.devices.get(&key).map(|device| device.sample_rate)
    }

    pub fn attach_slot(
        &mut self,
        slot: MicrophoneSlot,
        config: &AudioInputConfig,
        on_frame: impl FnMut(AudioFrame) + Send + 'static,
    ) -> Result<(), LiveCaptureError> {
        let Some(key) = self.prepare_slot_start(slot, config)? else {
            return Err(LiveCaptureError::Cpal(
                "shared microphone capture is not open".to_string(),
            ));
        };
        self.attach_to_device(key, slot, Box::new(on_frame))
    }

    pub fn start_slot(
        &mut self,
        slot: MicrophoneSlot,
        config: AudioInputConfig,
        on_frame: impl FnMut(AudioFrame) + Send + 'static,
    ) -> Result<(), LiveCaptureError> {
        let on_frame: SlotCallback = Box::new(on_frame);
        if let Some(key) = self.prepare_slot_start(slot, &config)? {
            return self.attach_to_device(key, slot, on_frame);
        }
        self.open_device(slot, config, on_frame, |runtime, config, fanout| {
            runtime.start(config, move |frame| dispatch_fanout(&fanout, frame))
        })
    }

    pub fn start_slot_processed<P, F>(
        &mut self,
        slot: MicrophoneSlot,
        config: AudioInputConfig,
        processor: P,
        on_frame: F,
    ) -> Result<(), LiveCaptureError>
    where
        P: AudioFrameProcessor + 'static,
        F: FnMut(AudioFrame) + Send + 'static,
    {
        let on_frame: SlotCallback = Box::new(on_frame);
        if let Some(key) = self.prepare_slot_start(slot, &config)? {
            // The device is already open and already leveled. Drop the second
            // processor so it cannot apply another hardware-gain pass.
            drop(processor);
            return self.attach_to_device(key, slot, on_frame);
        }
        self.open_device(slot, config, on_frame, |runtime, config, fanout| {
            runtime.start_processed(config, processor, move |frame| {
                dispatch_fanout(&fanout, frame)
            })
        })
    }

    pub fn start_slot_processed_with_warnings<P, F, W>(
        &mut self,
        slot: MicrophoneSlot,
        config: AudioInputConfig,
        processor: P,
        on_frame: F,
        on_warning: W,
    ) -> Result<(), LiveCaptureError>
    where
        P: AudioFrameProcessor + 'static,
        F: FnMut(AudioFrame) + Send + 'static,
        W: FnMut(String) + Send + 'static,
    {
        let on_frame: SlotCallback = Box::new(on_frame);
        if let Some(key) = self.prepare_slot_start(slot, &config)? {
            drop(processor);
            drop(on_warning);
            return self.attach_to_device(key, slot, on_frame);
        }
        self.open_device(slot, config, on_frame, |runtime, config, fanout| {
            runtime.start_processed_with_warnings(
                config,
                processor,
                move |frame| dispatch_fanout(&fanout, frame),
                on_warning,
            )
        })
    }

    pub fn stop_slot(&mut self, slot: MicrophoneSlot) {
        let Some(key) = self.slot_device.remove(&slot) else {
            return;
        };
        if let Some(device) = self.devices.get(&key)
            && let Ok(mut fanout) = device.fanout.lock()
        {
            fanout.remove(&slot);
        }
        let still_used = self.slot_device.values().any(|candidate| *candidate == key);
        if !still_used && let Some(mut device) = self.devices.remove(&key) {
            device.runtime.stop();
        }
    }

    pub fn stop_all(&mut self) {
        for device in self.devices.values_mut() {
            device.runtime.stop();
        }
        self.devices.clear();
        self.slot_device.clear();
    }

    pub fn is_running(&self, slot: MicrophoneSlot) -> bool {
        self.device_for_slot(slot)
            .is_some_and(|device| device.runtime.is_running())
    }

    pub fn active_slots(&self) -> Vec<MicrophoneSlot> {
        self.slot_device
            .iter()
            .filter_map(|(slot, key)| {
                self.devices
                    .get(key)
                    .is_some_and(|device| device.runtime.is_running())
                    .then_some(*slot)
            })
            .collect()
    }

    pub fn diagnostics(&self) -> Vec<MicrophoneRuntimeDiagnostic> {
        self.slot_device
            .iter()
            .filter_map(|(slot, key)| self.diagnostic_for(*slot, *key))
            .collect()
    }

    pub fn diagnostic(&self, slot: MicrophoneSlot) -> Option<MicrophoneRuntimeDiagnostic> {
        let key = self.slot_device.get(&slot).copied()?;
        self.diagnostic_for(slot, key)
    }

    pub fn total_dropped_frame_count(&self) -> u64 {
        self.devices
            .values()
            .map(|device| device.runtime.dropped_frame_count())
            .sum()
    }

    pub fn first_runtime_error(&self) -> Option<String> {
        self.devices
            .values()
            .find_map(|device| device.runtime.runtime_error())
    }

    fn diagnostic_for(
        &self,
        slot: MicrophoneSlot,
        key: u64,
    ) -> Option<MicrophoneRuntimeDiagnostic> {
        let device = self.devices.get(&key)?;
        Some(MicrophoneRuntimeDiagnostic {
            slot,
            running: device.runtime.is_running(),
            dropped_frame_count: device.runtime.dropped_frame_count(),
            runtime_error: device.runtime.runtime_error(),
        })
    }

    fn device_for_slot(&self, slot: MicrophoneSlot) -> Option<&OpenDevice<B>> {
        let key = self.slot_device.get(&slot).copied()?;
        self.devices.get(&key)
    }

    fn device_matches(device: &OpenDevice<B>, config: &AudioInputConfig) -> bool {
        same_physical_input(
            &config.device_id,
            config.core_audio_uid.as_deref(),
            &device.device_id,
            device.core_audio_uid.as_deref(),
        )
    }

    fn device_is_healthy(device: &OpenDevice<B>) -> bool {
        device.runtime.is_running() && device.runtime.runtime_error().is_none()
    }

    fn healthy_device_key(&self, config: &AudioInputConfig) -> Option<u64> {
        self.devices.iter().find_map(|(key, device)| {
            (Self::device_matches(device, config) && Self::device_is_healthy(device))
                .then_some(*key)
        })
    }

    fn prepare_slot_start(
        &mut self,
        slot: MicrophoneSlot,
        config: &AudioInputConfig,
    ) -> Result<Option<u64>, LiveCaptureError> {
        if let Some(key) = self.slot_device.get(&slot).copied() {
            let healthy = self.devices.get(&key).is_some_and(Self::device_is_healthy);
            if healthy {
                return Err(LiveCaptureError::AlreadyRunning);
            }
            self.stop_slot(slot);
        }
        self.retire_unhealthy_matches(config);
        Ok(self.healthy_device_key(config))
    }

    fn retire_unhealthy_matches(&mut self, config: &AudioInputConfig) {
        let stale = self
            .devices
            .iter()
            .filter_map(|(key, device)| {
                (Self::device_matches(device, config) && !Self::device_is_healthy(device))
                    .then_some(*key)
            })
            .collect::<Vec<_>>();
        for key in stale {
            let slots = self
                .slot_device
                .iter()
                .filter_map(|(slot, slot_key)| (*slot_key == key).then_some(*slot))
                .collect::<Vec<_>>();
            for slot in slots {
                self.stop_slot(slot);
            }
        }
    }

    fn attach_to_device(
        &mut self,
        key: u64,
        slot: MicrophoneSlot,
        on_frame: SlotCallback,
    ) -> Result<(), LiveCaptureError> {
        let device = self.devices.get(&key).ok_or_else(|| {
            LiveCaptureError::Cpal("shared microphone capture is not open".to_string())
        })?;
        device
            .fanout
            .lock()
            .map_err(|_| {
                LiveCaptureError::Cpal("shared microphone capture lock poisoned".to_string())
            })?
            .insert(slot, on_frame);
        self.slot_device.insert(slot, key);
        Ok(())
    }

    fn open_device(
        &mut self,
        slot: MicrophoneSlot,
        config: AudioInputConfig,
        on_frame: SlotCallback,
        start: impl FnOnce(
            &mut LiveCaptureRuntime<B>,
            AudioInputConfig,
            Arc<SlotFanout>,
        ) -> Result<(), LiveCaptureError>,
    ) -> Result<(), LiveCaptureError> {
        let fanout = Arc::new(Mutex::new(BTreeMap::from([(slot, on_frame)])));
        let mut runtime = LiveCaptureRuntime::new(B::default());
        start(&mut runtime, config.clone(), fanout.clone())?;
        let key = self.next_device_id;
        self.next_device_id = self.next_device_id.saturating_add(1);
        self.devices.insert(
            key,
            OpenDevice {
                runtime,
                device_id: config.device_id,
                core_audio_uid: config.core_audio_uid,
                sample_rate: config.sample_rate.unwrap_or(0),
                fanout,
            },
        );
        self.slot_device.insert(slot, key);
        Ok(())
    }
}

fn dispatch_fanout(fanout: &SlotFanout, frame: AudioFrame) {
    let Ok(mut slots) = fanout.lock() else {
        return;
    };
    for callback in slots.values_mut() {
        callback(frame.clone());
    }
}

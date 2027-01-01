use chrono::{TimeZone, Utc};
use wakenote::live_capture::AudioFrame;
use wakenote::multi_capture::{MicrophoneMixMode, MicrophoneMixer};
use wakenote::settings::MicrophoneSlot;

fn frame(samples: Vec<f32>, duration_ms: u64, captured_at_ms: i64) -> AudioFrame {
    AudioFrame {
        samples,
        duration_ms,
        captured_at: Utc
            .timestamp_millis_opt(captured_at_ms)
            .single()
            .expect("timestamp"),
    }
}

fn broadband_reference(total_samples: usize, sample_rate: u32) -> Vec<f32> {
    let mut seed = 0x1234_5678_u32;
    let mut smoothed_noise = 0.0_f32;
    (0..total_samples)
        .map(|index| {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let noise = (seed as f32 / u32::MAX as f32 - 0.5) * 0.16;
            smoothed_noise = smoothed_noise * 0.58 + noise * 0.42;
            let time = index as f32 / sample_rate as f32;
            let envelope = 0.55 + 0.45 * (std::f32::consts::TAU * 2.7 * time).sin().abs();
            envelope
                * (0.26 * (std::f32::consts::TAU * 113.0 * time).sin()
                    + 0.17 * (std::f32::consts::TAU * 241.0 * time).sin()
                    + smoothed_noise)
        })
        .collect()
}

fn fractional_delayed(source: &[f32], delay_at: impl Fn(usize) -> f64) -> Vec<f32> {
    (0..source.len())
        .map(|index| {
            let position = index as f64 - delay_at(index);
            if position < 0.0 {
                return 0.0;
            }
            let left = position.floor() as usize;
            let right = (left + 1).min(source.len() - 1);
            let fraction = (position - left as f64) as f32;
            source[left] + (source[right] - source[left]) * fraction
        })
        .collect()
}

fn feed_pair(
    mixer: &mut MicrophoneMixer,
    sample_rate: u32,
    primary: &[f32],
    secondary: &[f32],
    chunk_samples: usize,
) -> Vec<f32> {
    let active = [MicrophoneSlot::Primary, MicrophoneSlot::Secondary];
    let mut output = Vec::new();
    for start in (0..primary.len()).step_by(chunk_samples) {
        let end = (start + chunk_samples).min(primary.len());
        let captured_at_ms = ((end as u64 * 1_000) / u64::from(sample_rate)) as i64;
        output.extend(
            mixer
                .push_frame(
                    MicrophoneSlot::Primary,
                    sample_rate,
                    frame(
                        primary[start..end].to_vec(),
                        ((end - start) as u64 * 1_000) / u64::from(sample_rate),
                        captured_at_ms,
                    ),
                    &active,
                )
                .into_iter()
                .flat_map(|frame| frame.samples),
        );
        output.extend(
            mixer
                .push_frame(
                    MicrophoneSlot::Secondary,
                    sample_rate,
                    frame(
                        secondary[start..end].to_vec(),
                        ((end - start) as u64 * 1_000) / u64::from(sample_rate),
                        captured_at_ms,
                    ),
                    &active,
                )
                .into_iter()
                .flat_map(|frame| frame.samples),
        );
    }
    output
}

#[test]
fn blending_records_the_louder_microphone_until_it_knows_both() {
    let base_time = Utc.timestamp_millis_opt(0).single().unwrap();
    let active = [MicrophoneSlot::Primary, MicrophoneSlot::Secondary];
    for (primary, secondary) in [(0.8, 0.2), (0.2, 0.8)] {
        let mut mixer = MicrophoneMixer::new(10, base_time);
        for (slot, value) in [
            (MicrophoneSlot::Primary, primary),
            (MicrophoneSlot::Secondary, secondary),
        ] {
            let mixed = mixer.push_frame(slot, 10, frame(vec![value], 100, 100), &active);
            assert!(mixed.is_empty(), "wait for what the microphones hear later");
        }
        let mixed = mixer.flush();

        assert_eq!(mixed.len(), 1);
        assert_eq!(mixed[0].duration_ms, 100);
        assert_eq!(mixed[0].captured_at.timestamp_millis(), 100);
        assert_eq!(mixed[0].samples.len(), 1);
        assert!((mixed[0].samples[0] - 0.8).abs() < 0.0001);
    }
}

#[test]
fn mixer_resamples_each_device_to_the_shared_output_rate() {
    let base_time = Utc.timestamp_millis_opt(0).single().unwrap();
    let mut mixer = MicrophoneMixer::new(4, base_time);

    let mixed = mixer.push_frame(
        MicrophoneSlot::Primary,
        2,
        frame(vec![0.0, 1.0], 1_000, 1_000),
        &[MicrophoneSlot::Primary],
    );

    assert_eq!(mixed.len(), 1);
    assert_eq!(mixed[0].samples.len(), 4);
    assert!((mixed[0].samples[0] - 0.0).abs() < 0.0001);
    assert!((mixed[0].samples[1] - 0.0).abs() < 0.0001);
    assert!((mixed[0].samples[2] - 0.5).abs() < 0.0001);
    assert!((mixed[0].samples[3] - 1.0).abs() < 0.0001);
}

#[test]
fn mixer_continues_with_one_input_when_the_other_slot_stops() {
    let base_time = Utc.timestamp_millis_opt(0).single().unwrap();
    let mut mixer = MicrophoneMixer::new(10, base_time);

    assert!(
        mixer
            .push_frame(
                MicrophoneSlot::Primary,
                10,
                frame(vec![0.6], 100, 100),
                &[MicrophoneSlot::Primary, MicrophoneSlot::Secondary],
            )
            .is_empty()
    );

    let mixed = mixer.drain(&[MicrophoneSlot::Primary]);

    assert_eq!(mixed.len(), 1);
    assert_eq!(mixed[0].samples, vec![0.6]);
}

#[test]
fn mixer_bounds_latency_when_an_already_seen_input_stalls() {
    let base_time = Utc.timestamp_millis_opt(0).single().unwrap();
    let mut mixer = MicrophoneMixer::new(10, base_time);
    let active = [MicrophoneSlot::Primary, MicrophoneSlot::Secondary];

    mixer.push_frame(
        MicrophoneSlot::Primary,
        10,
        frame(vec![0.4], 100, 100),
        &active,
    );
    assert!(
        mixer
            .push_frame(
                MicrophoneSlot::Secondary,
                10,
                frame(vec![0.4], 100, 100),
                &active,
            )
            .is_empty()
    );
    assert!(
        mixer
            .push_frame(
                MicrophoneSlot::Primary,
                10,
                frame(vec![0.6], 100, 200),
                &active,
            )
            .is_empty()
    );

    for (value, captured_at) in [(0.7, 300), (0.8, 400)] {
        assert!(
            mixer
                .push_frame(
                    MicrophoneSlot::Primary,
                    10,
                    frame(vec![value], 100, captured_at),
                    &active,
                )
                .is_empty()
        );
    }
    let fallback = mixer.push_frame(
        MicrophoneSlot::Primary,
        10,
        frame(vec![0.9], 100, 500),
        &active,
    );

    assert_eq!(fallback.len(), 1);
    assert_eq!(fallback[0].samples, vec![0.4]);
}

#[test]
fn mixer_discards_frames_older_than_the_emitted_timeline() {
    let base_time = Utc.timestamp_millis_opt(0).single().unwrap();
    let mut mixer = MicrophoneMixer::with_mode(10, base_time, MicrophoneMixMode::Priority);
    let active = [MicrophoneSlot::Primary, MicrophoneSlot::Secondary];

    mixer.push_frame(
        MicrophoneSlot::Primary,
        10,
        frame(vec![0.7], 100, 100),
        &active,
    );
    let emitted = mixer.push_frame(
        MicrophoneSlot::Primary,
        10,
        frame(vec![0.9], 100, 300),
        &active,
    );
    assert_eq!(emitted.iter().flat_map(|item| &item.samples).count(), 1);

    let late = mixer.push_frame(
        MicrophoneSlot::Secondary,
        10,
        frame(vec![-0.7], 100, 100),
        &active,
    );
    assert!(late.is_empty());

    let tail = mixer.flush();
    let tail_samples = tail
        .iter()
        .flat_map(|item| item.samples.iter().copied())
        .collect::<Vec<_>>();
    assert_eq!(tail_samples, vec![0.9]);
}

#[test]
fn merge_of_a_duplicate_secondary_reproduces_the_single_signal() {
    let source = broadband_reference(48_000 * 2, 48_000);
    let merged = blend(&source, &source);
    let difference = merged
        .iter()
        .zip(&source)
        .map(|(merged, single)| (merged - single).abs())
        .fold(0.0_f32, f32::max);
    assert!(difference < 0.000_1, "changed by up to {difference}");
}

#[test]
fn blending_waits_220ms_for_the_later_microphone() {
    let base_time = Utc.timestamp_millis_opt(0).single().unwrap();
    let mut mixer = MicrophoneMixer::with_mode(1_000, base_time, MicrophoneMixMode::Merge);
    let active = [MicrophoneSlot::Primary, MicrophoneSlot::Secondary];

    for end in [100, 200] {
        assert!(
            mixer
                .push_frame(
                    MicrophoneSlot::Primary,
                    1_000,
                    frame(vec![0.2; 100], 100, end),
                    &active,
                )
                .is_empty()
        );
        assert!(
            mixer
                .push_frame(
                    MicrophoneSlot::Secondary,
                    1_000,
                    frame(vec![0.2; 100], 100, end),
                    &active,
                )
                .is_empty()
        );
    }

    assert!(
        mixer
            .push_frame(
                MicrophoneSlot::Primary,
                1_000,
                frame(vec![0.2; 100], 100, 300),
                &active,
            )
            .is_empty()
    );
    let emitted = mixer.push_frame(
        MicrophoneSlot::Secondary,
        1_000,
        frame(vec![0.2; 100], 100, 300),
        &active,
    );
    assert_eq!(
        emitted
            .iter()
            .map(|frame| frame.samples.len())
            .sum::<usize>(),
        80
    );
}

#[test]
fn priority_audio_uses_the_stronger_clean_microphone_without_blending() {
    let base_time = Utc.timestamp_millis_opt(0).single().unwrap();
    let mut mixer = MicrophoneMixer::with_mode(1_000, base_time, MicrophoneMixMode::Priority);
    let active = [MicrophoneSlot::Primary, MicrophoneSlot::Secondary];
    let mut output = Vec::new();

    for chunk in 1..=8 {
        let end = chunk * 100;
        let primary = vec![0.36; 100];
        let secondary = vec![0.08; 100];
        output.extend(
            mixer
                .push_frame(
                    MicrophoneSlot::Primary,
                    1_000,
                    frame(primary, 100, end),
                    &active,
                )
                .into_iter()
                .flat_map(|frame| frame.samples),
        );
        output.extend(
            mixer
                .push_frame(
                    MicrophoneSlot::Secondary,
                    1_000,
                    frame(secondary, 100, end),
                    &active,
                )
                .into_iter()
                .flat_map(|frame| frame.samples),
        );
    }
    output.extend(mixer.flush().into_iter().flat_map(|frame| frame.samples));

    let tail = &output[output.len().saturating_sub(200)..];
    let mean = tail.iter().copied().sum::<f32>() / tail.len() as f32;
    assert!((mean - 0.36).abs() < 0.01, "priority mean {mean}");
}

#[test]
fn priority_audio_requires_a_lasting_advantage_before_crossfading_sources() {
    let base_time = Utc.timestamp_millis_opt(0).single().unwrap();
    let mut mixer = MicrophoneMixer::with_mode(1_000, base_time, MicrophoneMixMode::Priority);
    let active = [MicrophoneSlot::Primary, MicrophoneSlot::Secondary];
    let mut push_chunk = |chunk: i64, primary: f32, secondary: f32| {
        let end = chunk * 100;
        let mut output = mixer
            .push_frame(
                MicrophoneSlot::Primary,
                1_000,
                frame(vec![primary; 100], 100, end),
                &active,
            )
            .into_iter()
            .flat_map(|frame| frame.samples)
            .collect::<Vec<_>>();
        output.extend(
            mixer
                .push_frame(
                    MicrophoneSlot::Secondary,
                    1_000,
                    frame(vec![secondary; 100], 100, end),
                    &active,
                )
                .into_iter()
                .flat_map(|frame| frame.samples),
        );
        output
    };

    for chunk in 1..=4 {
        let _ = push_chunk(chunk, 0.36, 0.08);
    }
    for chunk in 5..=9 {
        let output = push_chunk(chunk, 0.08, 0.36);
        let mean = output.iter().copied().sum::<f32>() / output.len() as f32;
        assert!(mean < 0.1, "priority switched before hysteresis: {mean}");
    }
    let switched = push_chunk(10, 0.08, 0.36);
    let tail = &switched[switched.len() - 20..];
    let tail_mean = tail.iter().copied().sum::<f32>() / tail.len() as f32;
    assert!(
        tail_mean > 0.34,
        "priority did not finish crossfade: {tail_mean}"
    );
}

#[test]
fn priority_audio_rejects_a_louder_clipped_microphone() {
    let base_time = Utc.timestamp_millis_opt(0).single().unwrap();
    let mut mixer = MicrophoneMixer::with_mode(1_000, base_time, MicrophoneMixMode::Priority);
    let active = [MicrophoneSlot::Primary, MicrophoneSlot::Secondary];
    let mut output = Vec::new();

    for chunk in 1..=8 {
        let end = chunk * 100;
        let primary = (0..100)
            .map(|index| if index % 2 == 0 { 0.32 } else { -0.32 })
            .collect();
        let clipped = (0..100)
            .map(|index| if index % 2 == 0 { 1.0 } else { -1.0 })
            .collect();
        output.extend(
            mixer
                .push_frame(
                    MicrophoneSlot::Primary,
                    1_000,
                    frame(primary, 100, end),
                    &active,
                )
                .into_iter()
                .flat_map(|frame| frame.samples),
        );
        output.extend(
            mixer
                .push_frame(
                    MicrophoneSlot::Secondary,
                    1_000,
                    frame(clipped, 100, end),
                    &active,
                )
                .into_iter()
                .flat_map(|frame| frame.samples),
        );
    }
    output.extend(mixer.flush().into_iter().flat_map(|frame| frame.samples));

    let tail_peak = output[output.len().saturating_sub(200)..]
        .iter()
        .fold(0.0_f32, |peak, sample| peak.max(sample.abs()));
    assert!(tail_peak < 0.4, "clipped source won priority: {tail_peak}");
}

/// How much of a sound is the voice at its own time, and not an echo or noise.
fn share_of_voice(sound: &[f32], voice: &[f32]) -> f64 {
    let sum = |left: &[f32], right: &[f32]| {
        left.iter()
            .zip(right)
            .map(|(left, right)| f64::from(*left) * f64::from(*right))
            .sum::<f64>()
    };
    sum(sound, voice) / (sum(sound, sound) * sum(voice, voice)).sqrt()
}

#[test]
fn blending_follows_two_clocks_that_drift_apart() {
    let voice = speech(3, 100);
    let primary = heard(&voice, 0, 1.0, 0.001, 7);
    let secondary = fractional_delayed(&primary, |index| 480.0 + index as f64 * 0.000_1);

    let output = blend(&primary, &secondary);

    let end = 48_000 * 5..;
    let share = share_of_voice(&output[end.clone()], &primary[end]);
    assert!(
        share > 0.93,
        "the second microphone was left behind: {share:.3}"
    );
}

#[test]
fn blending_has_no_clicks_or_holes_during_reflections_jitter_and_a_dropout() {
    const SAMPLE_RATE: u32 = 4_000;
    const TOTAL_SAMPLES: usize = SAMPLE_RATE as usize * 5;
    const CHUNK_SAMPLES: usize = 80;
    let source = broadband_reference(TOTAL_SAMPLES, SAMPLE_RATE);
    let delayed = fractional_delayed(&source, |_| 24.0);
    let reflected = fractional_delayed(&source, |_| 91.0);
    let secondary = delayed
        .iter()
        .zip(reflected)
        .map(|(direct, reflection)| direct * 0.58 + reflection * 0.52)
        .collect::<Vec<_>>();
    let base_time = Utc.timestamp_millis_opt(0).single().unwrap();
    let mut mixer = MicrophoneMixer::with_mode(SAMPLE_RATE, base_time, MicrophoneMixMode::Merge);
    let active = [MicrophoneSlot::Primary, MicrophoneSlot::Secondary];
    let jitter_ms = [0_i64, 3, -2, 1, -3, 2];
    let mut output = Vec::new();

    for (chunk, start) in (0..TOTAL_SAMPLES).step_by(CHUNK_SAMPLES).enumerate() {
        let end = (start + CHUNK_SAMPLES).min(TOTAL_SAMPLES);
        let captured_at_ms = ((end as u64 * 1_000) / u64::from(SAMPLE_RATE)) as i64;
        output.extend(
            mixer
                .push_frame(
                    MicrophoneSlot::Primary,
                    SAMPLE_RATE,
                    frame(source[start..end].to_vec(), 20, captured_at_ms),
                    &active,
                )
                .into_iter()
                .flat_map(|frame| frame.samples),
        );
        let dropout = (SAMPLE_RATE as usize * 2..SAMPLE_RATE as usize * 3).contains(&start);
        if !dropout {
            output.extend(
                mixer
                    .push_frame(
                        MicrophoneSlot::Secondary,
                        SAMPLE_RATE,
                        frame(
                            secondary[start..end].to_vec(),
                            20,
                            captured_at_ms + jitter_ms[chunk % jitter_ms.len()],
                        ),
                        &active,
                    )
                    .into_iter()
                    .flat_map(|frame| frame.samples),
            );
        }
    }
    output.extend(mixer.flush().into_iter().flat_map(|frame| frame.samples));

    assert!(output.len() >= TOTAL_SAMPLES - CHUNK_SAMPLES);
    let silence_ratio = output
        .iter()
        .filter(|sample| sample.abs() < 0.000_001)
        .count() as f64
        / output.len() as f64;
    assert!(
        silence_ratio < 0.02,
        "dropout injected silence: {silence_ratio:.3}"
    );
    let (max_jump_index, max_jump) = output
        .windows(2)
        .enumerate()
        .map(|(index, pair)| (index, (pair[1] - pair[0]).abs()))
        .max_by(|left, right| left.1.total_cmp(&right.1))
        .unwrap();
    let source_max_jump = source
        .windows(2)
        .map(|pair| (pair[1] - pair[0]).abs())
        .fold(0.0_f32, f32::max);
    assert!(
        max_jump <= source_max_jump + 0.12,
        "transition discontinuity {max_jump:.3} at {max_jump_index} ({:?}), source {source_max_jump:.3}",
        &output[max_jump_index.saturating_sub(3)..(max_jump_index + 5).min(output.len())],
    );
}

#[test]
fn priority_audio_preserves_every_sample_despite_callback_timestamp_jitter() {
    let mut mixer = MicrophoneMixer::with_mode(
        48_000,
        Utc.timestamp_millis_opt(0).unwrap(),
        MicrophoneMixMode::Priority,
    );
    let source = broadband_reference(48_000, 48_000);
    let jitter_ms = [0, 3, -2, 1, -3, 2];
    let mut output = Vec::new();
    for (chunk, samples) in source.chunks(480).enumerate() {
        output.extend(
            mixer
                .push_frame(
                    MicrophoneSlot::Primary,
                    48_000,
                    frame(
                        samples.to_vec(),
                        10,
                        (chunk as i64 + 1) * 10 + jitter_ms[chunk % 6],
                    ),
                    &[MicrophoneSlot::Primary],
                )
                .into_iter()
                .flat_map(|frame| frame.samples),
        );
    }
    output.extend(mixer.flush().into_iter().flat_map(|frame| frame.samples));
    assert_eq!(
        output.len(),
        source.len(),
        "callback jitter deleted audio samples"
    );
    assert_eq!(
        output, source,
        "callback jitter reordered or overwrote audio"
    );
}

#[test]
fn a_device_clock_that_runs_off_does_not_cut_the_recording() {
    const SAMPLE_RATE: u32 = 8_000;
    let active = [MicrophoneSlot::Primary, MicrophoneSlot::Secondary];
    // Microseconds for 10 ms of samples by the clock of the primary.
    for buffer_us in [10_010_i64, 9_990] {
        let base_time = Utc.timestamp_millis_opt(0).unwrap();
        let mut mixer =
            MicrophoneMixer::with_mode(SAMPLE_RATE, base_time, MicrophoneMixMode::Priority);
        let mut output = Vec::new();
        for chunk in 0..3_000 {
            let tone = (0..80)
                .map(|index| 0.3 * ((chunk * 80 + index) as f32 * 0.1).sin())
                .collect::<Vec<_>>();
            for (slot, samples, buffer_us) in [
                (MicrophoneSlot::Primary, tone, buffer_us),
                (MicrophoneSlot::Secondary, vec![-0.05; 80], 10_000),
            ] {
                let mut frame = frame(samples, 10, 0);
                frame.captured_at +=
                    chrono::Duration::microseconds((i64::from(chunk) + 1) * buffer_us);
                let frames = mixer.push_frame(slot, SAMPLE_RATE, frame, &active);
                output.extend(frames.into_iter().flat_map(|frame| frame.samples));
            }
        }

        // The tone moves by 0.03 from one sample to the next at most.
        let jumps = output
            .windows(2)
            .enumerate()
            .filter(|(_, near)| (near[1] - near[0]).abs() > 0.035)
            .map(|(index, _)| index / 8)
            .collect::<Vec<_>>();
        assert!(
            jumps.is_empty(),
            "{buffer_us} us for 10 ms: cuts at {jumps:?} ms"
        );
    }
}

#[test]
fn priority_audio_resampling_does_not_depend_on_callback_buffer_size() {
    let source = (0..48_000)
        .map(|index| 0.6 * (std::f32::consts::TAU * 1_000.0 * index as f32 / 48_000.0).sin())
        .collect::<Vec<_>>();
    let render = |chunk_samples: usize| {
        let mut mixer = MicrophoneMixer::with_mode(
            44_100,
            Utc.timestamp_millis_opt(0).unwrap(),
            MicrophoneMixMode::Priority,
        );
        let mut output = Vec::new();
        for start in (0..source.len()).step_by(chunk_samples) {
            let end = (start + chunk_samples).min(source.len());
            let mut input = frame(source[start..end].to_vec(), 1, 0);
            input.captured_at += chrono::Duration::microseconds(end as i64 * 1_000_000 / 48_000);
            output.extend(
                mixer
                    .push_frame(
                        MicrophoneSlot::Primary,
                        48_000,
                        input,
                        &[MicrophoneSlot::Primary],
                    )
                    .into_iter()
                    .flat_map(|frame| frame.samples),
            );
        }
        output.extend(mixer.flush().into_iter().flat_map(|frame| frame.samples));
        output
    };
    let large = render(48_000);
    let small = render(512);
    assert_eq!(
        small.len(),
        44_100,
        "resampling rounded each buffer separately"
    );
    assert_eq!(small.len(), large.len());
    let error = small
        .iter()
        .zip(&large)
        .map(|(a, b)| (a - b).abs())
        .fold(0.0_f32, f32::max);
    assert!(
        error < 0.0001,
        "resampling changed waveform at buffer boundaries: {error}"
    );
}

#[test]
fn priority_audio_crossfade_does_not_clip_correlated_loud_inputs() {
    let mut mixer = MicrophoneMixer::with_mode(
        1_000,
        Utc.timestamp_millis_opt(0).unwrap(),
        MicrophoneMixMode::Priority,
    );
    let active = [MicrophoneSlot::Primary, MicrophoneSlot::Secondary];
    let mut output = Vec::new();
    for chunk in 1..=12 {
        let (primary, secondary) = if chunk <= 4 { (0.8, 0.2) } else { (0.3, 0.95) };
        for (slot, value) in [
            (MicrophoneSlot::Primary, primary),
            (MicrophoneSlot::Secondary, secondary),
        ] {
            output.extend(
                mixer
                    .push_frame(
                        slot,
                        1_000,
                        frame(vec![value; 100], 100, chunk * 100),
                        &active,
                    )
                    .into_iter()
                    .flat_map(|frame| frame.samples),
            );
        }
    }
    output.extend(mixer.flush().into_iter().flat_map(|frame| frame.samples));
    let peak = output.iter().copied().fold(0.0_f32, f32::max);
    assert!(
        peak <= 0.95001,
        "priority crossfade amplified and clipped clean inputs: {peak}"
    );
    assert!(
        output.last().unwrap() > &0.94,
        "priority did not select the better input"
    );
}

#[test]
fn priority_audio_crossfades_when_a_missing_selected_input_returns() {
    let mut mixer = MicrophoneMixer::with_mode(
        1_000,
        Utc.timestamp_millis_opt(0).unwrap(),
        MicrophoneMixMode::Priority,
    );
    let active = [MicrophoneSlot::Primary, MicrophoneSlot::Secondary];
    let mut output = Vec::new();
    for chunk in 1..=12 {
        output.extend(
            mixer
                .push_frame(
                    MicrophoneSlot::Primary,
                    1_000,
                    frame(vec![0.08; 100], 100, chunk * 100),
                    &active,
                )
                .into_iter()
                .flat_map(|frame| frame.samples),
        );
        if !(5..=8).contains(&chunk) {
            output.extend(
                mixer
                    .push_frame(
                        MicrophoneSlot::Secondary,
                        1_000,
                        frame(vec![0.36; 100], 100, chunk * 100),
                        &active,
                    )
                    .into_iter()
                    .flat_map(|frame| frame.samples),
            );
        }
    }
    output.extend(mixer.flush().into_iter().flat_map(|frame| frame.samples));
    let return_jump = output[700..]
        .windows(2)
        .map(|pair| (pair[1] - pair[0]).abs())
        .fold(0.0_f32, f32::max);
    assert!(
        return_jump < 0.02,
        "reconnected input caused an abrupt waveform jump: {return_jump}"
    );
    assert!(output.last().unwrap() > &0.34);
}

#[test]
fn priority_audio_rejects_louder_unclipped_static_in_favor_of_clean_voice() {
    let mut mixer = MicrophoneMixer::with_mode(
        48_000,
        Utc.timestamp_millis_opt(0).unwrap(),
        MicrophoneMixMode::Priority,
    );
    let source = (0..48_000)
        .map(|index| 0.12 * (std::f32::consts::TAU * 220.0 * index as f32 / 48_000.0).sin())
        .collect::<Vec<_>>();
    let mut seed = 0x9173_1521_u32;
    let static_noise = (0..48_000)
        .map(|_| {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            seed as f32 / u32::MAX as f32 - 0.5
        })
        .collect::<Vec<_>>();
    let mut output = feed_pair(&mut mixer, 48_000, &source, &static_noise, 480);
    output.extend(mixer.flush().into_iter().flat_map(|frame| frame.samples));
    let error = output
        .iter()
        .zip(&source)
        .map(|(actual, clean)| (actual - clean).abs())
        .fold(0.0_f32, f32::max);
    assert!(
        error < 0.0001,
        "louder static was selected over clean voice: {error}"
    );
}

#[test]
fn resampler_retains_phase_when_a_buffer_is_shorter_than_one_output_sample() {
    let mut mixer = MicrophoneMixer::with_mode(
        1,
        Utc.timestamp_millis_opt(0).unwrap(),
        MicrophoneMixMode::Priority,
    );
    let mut output = Vec::new();
    for (index, value) in [0.1, 0.2, 0.3, 0.4].into_iter().enumerate() {
        output.extend(
            mixer
                .push_frame(
                    MicrophoneSlot::Primary,
                    2,
                    frame(vec![value], 500, (index as i64 + 1) * 500),
                    &[MicrophoneSlot::Primary],
                )
                .into_iter()
                .flat_map(|frame| frame.samples),
        );
    }
    output.extend(mixer.flush().into_iter().flat_map(|frame| frame.samples));
    assert_eq!(output, vec![0.2, 0.4]);
}

#[test]
fn priority_audio_switches_from_startup_static_to_quiet_clean_voice() {
    let mut mixer = MicrophoneMixer::with_mode(
        48_000,
        Utc.timestamp_millis_opt(0).unwrap(),
        MicrophoneMixMode::Priority,
    );
    let voice = (0..48_000)
        .map(|index| {
            if index < 4_800 {
                0.0
            } else {
                0.04 * (std::f32::consts::TAU * 220.0 * index as f32 / 48_000.0).sin()
            }
        })
        .collect::<Vec<_>>();
    let interference = (0..48_000)
        .map(|index| if index % 4 < 2 { 0.4 } else { -0.4 })
        .collect::<Vec<_>>();
    let mut output = feed_pair(&mut mixer, 48_000, &voice, &interference, 480);
    output.extend(mixer.flush().into_iter().flat_map(|frame| frame.samples));
    assert_eq!(output.len(), voice.len());
    let error = output[24_000..]
        .iter()
        .zip(&voice[24_000..])
        .map(|(actual, clean)| (actual - clean).abs())
        .fold(0.0_f32, f32::max);
    assert!(
        error < 0.0001,
        "startup static held priority after quiet voice arrived: {error}"
    );
}

#[test]
fn priority_of_identical_samples_does_not_sum_the_two_slots() {
    const SAMPLE_RATE: u32 = 1_000;
    let base_time = Utc.timestamp_millis_opt(0).single().unwrap();
    let mut mixer = MicrophoneMixer::with_mode(SAMPLE_RATE, base_time, MicrophoneMixMode::Priority);
    let source = vec![0.4_f32; 800];
    let mut mixed = feed_pair(&mut mixer, SAMPLE_RATE, &source, &source, 100);
    mixed.extend(mixer.flush().into_iter().flat_map(|frame| frame.samples));

    assert!(!mixed.is_empty());
    let peak = mixed
        .iter()
        .map(|sample| sample.abs())
        .fold(0.0_f32, f32::max);
    assert!(
        peak < 0.55,
        "identical priority inputs were summed (peak {peak})"
    );
    let loud = mixed
        .iter()
        .filter(|sample| sample.abs() > 0.2)
        .copied()
        .collect::<Vec<_>>();
    assert!(!loud.is_empty());
    let mean = loud.iter().sum::<f32>() / loud.len() as f32;
    assert!(
        (mean - 0.4).abs() < 0.05,
        "priority output left the single-signal level (mean {mean})"
    );
}

#[test]
fn priority_audio_preserves_a_dropped_callback_gap_instead_of_shifting_later_audio() {
    let mut mixer = MicrophoneMixer::with_mode(
        48_000,
        Utc.timestamp_millis_opt(0).unwrap(),
        MicrophoneMixMode::Priority,
    );
    let ends = [10, 30, 40].map(|end| {
        let output = mixer.push_frame(
            MicrophoneSlot::Primary,
            48_000,
            frame(vec![0.2; 480], 10, end),
            &[MicrophoneSlot::Primary],
        );
        output.last().unwrap().captured_at.timestamp_millis()
    });
    assert_eq!(ends, [10, 30, 40]);
}

/// One loud spoken phrase, repeated with the given pause after it.
fn speech(repetitions: usize, pause_ms: usize) -> Vec<f32> {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/quiet-voice-48khz.wav");
    let phrase = hound::WavReader::open(path)
        .unwrap()
        .samples::<i16>()
        .map(|sample| f32::from(sample.unwrap()) / f32::from(i16::MAX))
        .collect::<Vec<_>>();
    let peak = phrase
        .iter()
        .fold(0.0_f32, |peak, sample| peak.max(sample.abs()));
    let mut phrase = phrase
        .into_iter()
        .take(105_600)
        .map(|sample| sample * 0.6 / peak)
        .collect::<Vec<_>>();
    phrase.extend(vec![0.0; 48 * pause_ms]);
    phrase.repeat(repetitions)
}

/// The voice at one microphone, over a low rumble with this effective level.
fn heard(voice: &[f32], delay_ms: usize, gain: f32, noise: f32, mut seed: u32) -> Vec<f32> {
    let mut rumble = 0.0_f32;
    (0..voice.len())
        .map(|index| {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            rumble += 0.05 * ((seed as f32 / u32::MAX as f32 - 0.5) - rumble);
            let noise = rumble / 0.046 * noise;
            let voice = index
                .checked_sub(48 * delay_ms)
                .map_or(0.0, |index| voice[index]);
            voice * gain + noise
        })
        .collect()
}

fn mix(
    mode: MicrophoneMixMode,
    sample_rate: u32,
    primary: &[f32],
    secondary: &[f32],
    chunk_samples: usize,
) -> Vec<f32> {
    let mut mixer =
        MicrophoneMixer::with_mode(sample_rate, Utc.timestamp_millis_opt(0).unwrap(), mode);
    let mut output = feed_pair(&mut mixer, sample_rate, primary, secondary, chunk_samples);
    output.extend(mixer.flush().into_iter().flat_map(|frame| frame.samples));
    assert_eq!(output.len(), primary.len());
    output
}

fn priority_mix(primary: &[f32], secondary: &[f32], chunk_samples: usize) -> Vec<f32> {
    mix(
        MicrophoneMixMode::Priority,
        48_000,
        primary,
        secondary,
        chunk_samples,
    )
}

fn blend(primary: &[f32], secondary: &[f32]) -> Vec<f32> {
    mix(MicrophoneMixMode::Merge, 48_000, primary, secondary, 480)
}

fn decibels(sound: &[f32], reference: &[f32]) -> f64 {
    let energy = |samples: &[f32]| {
        samples
            .iter()
            .map(|sample| f64::from(*sample).powi(2))
            .sum::<f64>()
    };
    10.0 * (energy(sound) / energy(reference)).log10()
}

/// The microphones that were recorded one after the other, each with the
/// millisecond at which it took over.
fn recorded_microphones(
    output: &[f32],
    primary: &[f32],
    secondary: &[f32],
) -> Vec<(MicrophoneSlot, usize)> {
    let mut recorded: Vec<(MicrophoneSlot, usize)> = Vec::new();
    for start in (0..output.len()).step_by(240) {
        let range = start..(start + 240).min(output.len());
        let slot = if output[range.clone()] == primary[range.clone()] {
            MicrophoneSlot::Primary
        } else if output[range.clone()] == secondary[range] {
            MicrophoneSlot::Secondary
        } else {
            continue;
        };
        if recorded.last().is_none_or(|(last, _)| *last != slot) {
            recorded.push((slot, start / 48));
        }
    }
    recorded
}

#[test]
fn priority_audio_stays_on_one_microphone_while_both_hear_the_same_voice() {
    let voice = speech(3, 200);
    for (delay_ms, chunk_samples) in [(3, 480), (52, 480), (120, 480), (52, 240), (52, 4_800)] {
        let early = heard(&voice, 0, 1.0, 0.001, 7);
        let late = heard(&voice, delay_ms, 0.9, 0.001, 11);
        for (label, primary, secondary) in [
            ("primary first", &early, &late),
            ("secondary first", &late, &early),
        ] {
            let output = priority_mix(primary, secondary, chunk_samples);
            let recorded = recorded_microphones(&output, primary, secondary);
            assert_eq!(
                recorded.len(),
                1,
                "{label}, {delay_ms} ms apart, {chunk_samples} samples at a time: {recorded:?}",
            );
        }
    }
}

#[test]
fn priority_audio_does_not_follow_the_background_noise_between_phrases() {
    let voice = speech(5, 1_500);
    let noisy = heard(&voice, 0, 0.35, 0.0115, 7);
    let clear = heard(&voice, 52, 1.0, 0.001, 11);

    let output = priority_mix(&noisy, &clear, 480);
    let recorded = recorded_microphones(&output, &noisy, &clear);

    assert!(
        recorded.len() <= 2,
        "a pause brought the noisy microphone back: {recorded:?}"
    );
    let (slot, since_ms) = *recorded.last().unwrap();
    assert_eq!(slot, MicrophoneSlot::Secondary, "{recorded:?}");
    assert!(since_ms < 2_000, "{recorded:?}");
}

#[test]
fn priority_audio_leaves_a_microphone_that_goes_silent_in_the_middle_of_speech() {
    const LOST_MS: usize = 3_000;
    let voice = speech(4, 100);
    for other_gain in [0.7, 0.15] {
        let mut lost = heard(&voice, 0, 1.0, 0.001, 7);
        let other = heard(&voice, 52, other_gain, 0.001, 11);
        lost[48 * LOST_MS..].fill(0.0);

        let output = priority_mix(&other, &lost, 480);
        let recorded = recorded_microphones(&output, &other, &lost);

        let (slot, since_ms) = *recorded.last().unwrap();
        assert_eq!(
            slot,
            MicrophoneSlot::Primary,
            "gain {other_gain}: {recorded:?}"
        );
        assert!(
            (LOST_MS..LOST_MS + 1_500).contains(&since_ms),
            "gain {other_gain}: {recorded:?}"
        );
    }
}

#[test]
fn blending_keeps_two_people_who_each_wear_a_microphone() {
    let phrase = speech(1, 0);
    let other_phrase = phrase.iter().rev().copied().collect::<Vec<_>>();
    let silence = vec![0.0; phrase.len()];
    let first = [&phrase[..], &silence, &phrase, &silence].concat();
    let second = [&silence[..], &other_phrase, &silence, &other_phrase].concat();
    // Hardly any noise, so the moment of a change is the only one in which
    // both microphones hear something.
    let primary = heard(&first, 0, 1.0, 0.0005, 7);
    let secondary = heard(&second, 0, 1.0, 0.0005, 11);

    let output = blend(&primary, &secondary);

    for turn in 0..4 {
        let turn_samples = turn * phrase.len()..(turn + 1) * phrase.len();
        let speaker = if turn % 2 == 0 { &primary } else { &secondary };
        let level = decibels(&output[turn_samples.clone()], &speaker[turn_samples]);
        assert!(level > -0.5, "turn {turn} was recorded at {level:.1} dB");
    }
}

#[test]
fn blending_records_the_microphone_that_works_when_the_other_is_silent() {
    let voice = heard(&speech(2, 200), 0, 1.0, 0.001, 7);
    let silence = vec![0.0; voice.len()];
    for (label, primary, secondary) in [
        ("silent primary", &silence, &voice),
        ("silent secondary", &voice, &silence),
    ] {
        let level = decibels(&blend(primary, secondary), &voice);
        assert!(level > -0.5, "{label}: recorded at {level:.1} dB");
    }
}

/// The voice at a microphone with the reflections of its own place.
fn in_a_room(voice: &[f32], reflections_ms: [usize; 4]) -> Vec<f32> {
    (0..voice.len())
        .map(|index| {
            let reflected = reflections_ms.iter().zip([0.5, -0.4, 0.35, -0.3]);
            voice[index]
                + reflected
                    .filter_map(|(delay_ms, gain)| {
                        Some(voice[index.checked_sub(48 * delay_ms)?] * gain)
                    })
                    .sum::<f32>()
        })
        .collect()
}

/// A click is a sharper corner than either microphone recorded around it.
fn assert_no_clicks(label: &str, output: &[f32], microphones: [&[f32]; 2], around_ms: usize) {
    let corners = |sound: &[f32]| {
        let mut sharpest = vec![0.0_f32; sound.len() / 480 + 1];
        for (index, near) in sound.windows(3).enumerate() {
            let corner = (near[0] - 2.0 * near[1] + near[2]).abs();
            sharpest[index / 480] = corner.max(sharpest[index / 480]);
        }
        sharpest
    };
    let recorded = microphones.map(corners);
    let around = around_ms / 10 + 1;
    for (index, corner) in corners(output).into_iter().enumerate() {
        let sharpest = recorded
            .iter()
            .flat_map(|corners| {
                &corners[index.saturating_sub(around)..(index + around + 1).min(corners.len())]
            })
            .copied()
            .fold(0.01, f32::max);
        assert!(
            corner < sharpest * 1.3,
            "{label}: a click at {} ms, {corner:.3} against {sharpest:.3}",
            index * 10,
        );
    }
}

#[test]
fn blending_plays_a_voice_once_that_both_microphones_hear() {
    let voice = speech(2, 200);
    let near = in_a_room(&voice, [3, 8, 14, 21]);
    let far = in_a_room(&voice, [5, 11, 17, 29]);
    // A negative gain is a microphone that is wired the other way round.
    for (delay_ms, gain) in [(0, 0.9), (52, 0.9), (52, -0.9), (130, 0.9)] {
        let early = heard(&near, 0, 1.0, 0.001, 7);
        let late = heard(&far, delay_ms, gain, 0.001, 11);
        let late_voice = heard(&voice, delay_ms, gain, 0.0, 1);
        for (label, primary, secondary, voice) in [
            ("primary first", &early, &late, &voice),
            ("secondary first", &late, &early, &late_voice),
        ] {
            let output = blend(primary, secondary);
            let blended = share_of_voice(&output[48_000..], &voice[48_000..]);
            let alone = share_of_voice(&primary[48_000..], &voice[48_000..]);
            assert!(
                blended > alone + 0.03,
                "{label}, {delay_ms} ms apart: {blended:.3} against {alone:.3} with one microphone",
            );
            assert_no_clicks(label, &output, [primary, secondary], delay_ms);
        }
    }
}

/// Blends 10 ms at a time. `input` gives the samples of a microphone from this
/// one on, or none while nothing arrives, and `active` the open microphones.
fn blend_live(
    total: usize,
    active: impl Fn(usize) -> Vec<MicrophoneSlot>,
    input: impl Fn(MicrophoneSlot, usize) -> Option<Vec<f32>>,
) -> Vec<f32> {
    let mut mixer = MicrophoneMixer::new(48_000, Utc.timestamp_millis_opt(0).unwrap());
    let mut output = Vec::new();
    for start in (0..total).step_by(480) {
        let active = active(start);
        for slot in &active {
            let Some(samples) = input(*slot, start) else {
                continue;
            };
            let heard = frame(samples, 10, (start as i64 + 480) / 48);
            let frames = mixer.push_frame(*slot, 48_000, heard, &active);
            output.extend(frames.into_iter().flat_map(|frame| frame.samples));
        }
    }
    output.extend(mixer.flush().into_iter().flat_map(|frame| frame.samples));
    assert_eq!(output.len(), total);
    output
}

const BOTH: [MicrophoneSlot; 2] = [MicrophoneSlot::Primary, MicrophoneSlot::Secondary];

/// Two people who each wear a microphone in one room, the second one a wireless
/// microphone: 52 ms late. Returns both microphones and where the second person
/// starts to speak.
fn two_people_in_one_room(second_person: &[f32]) -> ([Vec<f32>; 2], usize) {
    let phrase = speech(1, 100);
    let start = phrase.len();
    let first = [&phrase[..], &vec![0.0; second_person.len()]].concat();
    let second = [&vec![0.0; start][..], second_person].concat();
    let heard_both = |delay_ms, gains: [f32; 2], seed| {
        heard(&first, delay_ms, gains[0], 0.0005, seed)
            .iter()
            .zip(heard(&second, delay_ms, gains[1], 0.0, seed))
            .map(|(first, second)| first + second)
            .collect::<Vec<_>>()
    };
    let microphones = [
        heard_both(0, [1.0, 0.05], 7),
        heard_both(52, [0.5, 1.0], 11),
    ];
    (microphones, start)
}

#[test]
fn blending_keeps_both_people_when_a_callback_is_lost() {
    let answer = speech(1, 0).into_iter().rev().collect::<Vec<_>>();
    let (microphones, start) = two_people_in_one_room(&answer[..48 * 1_500]);
    for lost in BOTH {
        let lost_at = start / 480 * 480;
        let output = blend_live(
            microphones[0].len(),
            |_| BOTH.to_vec(),
            |slot, at| {
                (slot != lost || at != lost_at)
                    .then(|| microphones[slot as usize][at..at + 480].to_vec())
            },
        );
        let second = start + 480 * 2..start + 48 * 1_000;
        let late = second.start + 48 * 52..second.end + 48 * 52;
        let level = decibels(&output[second], &microphones[1][late]);
        assert!(
            level > -1.5,
            "{lost:?} lost 10 ms: the second person is recorded at {level:.1} dB"
        );
    }
}

#[test]
fn blending_fades_out_of_a_microphone_before_it_breaks_off() {
    let tone = (0..48 * 1_500)
        .map(|index| 0.3 * (index as f32 * 0.03).sin())
        .collect::<Vec<_>>();
    let (microphones, start) = two_people_in_one_room(&tone);
    // At several points of the wave.
    for lost_ms in [500, 510, 520, 530] {
        let lost_at = (start + 48 * lost_ms) / 480 * 480;
        let output = blend_live(
            microphones[0].len(),
            |_| BOTH.to_vec(),
            |slot, at| {
                (slot == MicrophoneSlot::Primary || at < lost_at)
                    .then(|| microphones[slot as usize][at..at + 480].to_vec())
            },
        );
        let [primary, secondary] = &microphones;
        assert_no_clicks(
            &format!("lost after {lost_ms} ms"),
            &output,
            [primary, secondary],
            60,
        );
    }
}

#[test]
fn blending_prefers_the_closer_microphone_once_both_hear_the_same_voices() {
    let tone = |pitch: f32, level: f32| {
        (0..48_000)
            .map(|index| level * (index as f32 * pitch).sin())
            .collect::<Vec<_>>()
    };
    // The tones tell how much of each microphone is recorded.
    let (loud, quiet) = (tone(0.03, 0.3), tone(0.05, 0.15));
    let phrase = speech(1, 100);
    let other_phrase = phrase.iter().rev().copied().collect::<Vec<_>>();
    for (label, second_phrase, expected) in [
        ("the same voice", &phrase, 0.9..1.0),
        ("two people", &other_phrase, 0.7..0.85),
    ] {
        let hear = |phrase: &[f32], delay_ms, tone: &[f32], seed| {
            let voice = [phrase, &vec![0.0; tone.len()]].concat();
            let mut heard = heard(&voice, delay_ms, 1.0, 0.0005, seed);
            for (sample, tone) in heard[phrase.len()..].iter_mut().zip(tone) {
                *sample += tone;
            }
            heard
        };
        let primary = hear(&phrase, 0, &loud, 7);
        let secondary = hear(second_phrase, 52, &quiet, 11);

        let output = blend(&primary, &secondary);

        let range = 24_000..43_200;
        let product = |sound: &[f32]| {
            sound
                .iter()
                .zip(&loud[range.clone()])
                .map(|(sound, loud)| sound * loud)
                .sum::<f32>()
        };
        let kept = product(&output[phrase.len()..][range.clone()]) / product(&loud[range.clone()]);
        assert!(expected.contains(&kept), "{label}: kept {kept:.2} of it");
    }
}

#[test]
fn blending_goes_on_with_the_later_microphone_alone() {
    let answer = speech(1, 0).into_iter().rev().collect::<Vec<_>>();
    let (microphones, start) = two_people_in_one_room(&answer[..48 * 1_500]);
    let alone = start / 480 * 480;
    let output = blend_live(
        microphones[0].len(),
        |at| {
            if at < alone {
                BOTH.to_vec()
            } else {
                vec![MicrophoneSlot::Secondary]
            }
        },
        |slot, at| Some(microphones[slot as usize][at..at + 480].to_vec()),
    );
    // Alone, it is recorded as it arrives.
    let settled = alone + 48 * 100..;
    assert_eq!(output[settled.clone()], microphones[1][settled]);
}

#[test]
fn blending_lines_up_a_microphone_again_that_comes_back_later_than_before() {
    let voice = speech(3, 100);
    let primary = heard(&voice, 0, 1.0, 0.001, 7);
    let mut secondary = heard(&voice, 52, 0.9, 0.001, 11);
    let (lost, back) = (48 * 2_000, 48 * 3_000);
    secondary[back..].copy_from_slice(&heard(&voice, 75, 0.9, 0.001, 11)[back..]);
    for silent in [true, false] {
        let output = blend_live(
            voice.len(),
            |_| BOTH.to_vec(),
            |slot, at| match slot {
                MicrophoneSlot::Primary => Some(primary[at..at + 480].to_vec()),
                _ if !(lost..back).contains(&at) => Some(secondary[at..at + 480].to_vec()),
                _ => silent.then(|| vec![0.0; 480]),
            },
        );

        // After a gap nothing is taken for granted. Silence is no gap.
        let settled = back + if silent { 48 * 2_000 } else { 0 }..;
        let share = share_of_voice(&output[settled.clone()], &voice[settled]);
        assert!(share > 0.985, "silent {silent}: heard twice, {share:.3}");
        assert_no_clicks(
            &format!("silent {silent}"),
            &output,
            [&primary, &secondary],
            80,
        );
    }
}

#[test]
fn blending_records_one_microphone_while_the_other_hears_two_equal_echoes() {
    let voice = speech(3, 100);
    let moved = 48 * 2_300;
    let primary = heard(&voice, 0, 1.0, 0.001, 7);
    let echoes = [30, 47].map(|delay_ms| heard(&voice, delay_ms, 0.35, 0.001, 11));
    let echoing = |index: usize| echoes[0][index] + echoes[1][index];
    let clear = heard(&voice, 52, 0.7, 0.001, 11);
    let other = voice.iter().rev().copied().collect::<Vec<_>>();
    for (before, sound) in [
        ("the same echoes", None),
        ("one delay", Some(&clear)),
        ("another person", Some(&other)),
    ] {
        let secondary = (0..voice.len())
            .map(|index| match sound {
                Some(sound) if index < moved => sound[index],
                _ => echoing(index),
            })
            .collect::<Vec<_>>();
        let output = blend(&primary, &secondary);
        let settled = moved + 48 * 2_500..;
        assert!(
            output[settled.clone()] == primary[settled],
            "after {before}: recorded with an echo"
        );
    }
}

#[test]
fn blending_keeps_the_first_sound_of_an_answer() {
    let phrase = speech(1, 0);
    let pause = vec![0.0; 48 * 300];
    let answer = (0..48 * 500)
        .map(|index| 0.3 * (index as f32 * 0.03).sin())
        .collect::<Vec<_>>();
    let first = [&phrase[..], &pause, &vec![0.0; answer.len()]].concat();
    let second = [&vec![0.0; phrase.len()][..], &pause, &answer].concat();
    let primary = heard(&first, 0, 1.0, 0.0005, 7);
    let secondary = heard(&second, 0, 1.0, 0.0005, 11);

    let output = blend(&primary, &secondary);

    let start = phrase.len() + pause.len();
    let level = decibels(&output[start..][..240], &secondary[start..][..240]);
    assert!(level > -3.0, "the answer starts at {level:.1} dB");
}

#[test]
fn priority_audio_forgets_a_bump_when_the_selected_microphone_goes_silent() {
    const LOST_MS: usize = 3_000;
    let voice = speech(3, 100);
    let mut other = heard(&voice, 52, 0.25, 0.001, 7);
    for (index, sample) in other[48 * 2_500..][..48 * 200].iter_mut().enumerate() {
        *sample = 0.5 * (index as f32 * 0.02).sin();
    }
    let mut lost = heard(&voice, 0, 1.0, 0.001, 11);
    lost[48 * LOST_MS..].fill(0.0);

    let output = priority_mix(&other, &lost, 480);
    let recorded = recorded_microphones(&output, &other, &lost);

    let (slot, since_ms) = *recorded.last().unwrap();
    assert_eq!(slot, MicrophoneSlot::Primary, "{recorded:?}");
    assert!(since_ms < LOST_MS + 1_500, "{recorded:?}");
}

#[test]
fn priority_audio_does_not_change_between_two_hissing_microphones() {
    let mut seed = 7_u32;
    let mut hiss = || {
        (0..48_000 * 3)
            .map(|_| {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                (seed as f32 / u32::MAX as f32 - 0.5) * 0.04
            })
            .collect::<Vec<_>>()
    };
    let (primary, secondary) = (hiss(), hiss());

    let output = priority_mix(&primary, &secondary, 480);
    let recorded = recorded_microphones(&output, &primary, &secondary);

    assert_eq!(recorded.len(), 1, "{recorded:?}");
}

/// Steady sounds at the two microphones, 100 ms for each pair of levels.
fn priority_levels(levels: &[(f32, f32)]) -> Vec<f32> {
    let steady = |level: fn(&(f32, f32)) -> f32| {
        levels
            .iter()
            .flat_map(|pair| [level(pair); 100])
            .collect::<Vec<_>>()
    };
    let (primary, secondary) = (steady(|pair| pair.0), steady(|pair| pair.1));
    mix(MicrophoneMixMode::Priority, 1_000, &primary, &secondary, 10)
        .chunks(100)
        .map(|window| window[99])
        .collect()
}

#[test]
fn priority_audio_changes_only_for_a_clearly_and_steadily_better_microphone() {
    let start = vec![(0.3, 0.1); 5];

    let slightly_better = [start.clone(), vec![(0.3, 0.4); 20]].concat();
    assert_eq!(priority_levels(&slightly_better), vec![0.3; 25]);

    let now_and_then = [start.clone(), [(0.2, 0.4), (0.2, 0.15)].repeat(10)].concat();
    assert!(
        priority_levels(&now_and_then)[5..]
            .iter()
            .all(|level| *level == 0.2)
    );

    let much_better = [start, vec![(0.2, 0.4); 20]].concat();
    assert_eq!(priority_levels(&much_better).last(), Some(&0.4));
}

#[test]
fn priority_audio_keeps_its_microphone_over_a_long_pause() {
    // The weaker microphone hears the next word first.
    let levels = [
        vec![(0.07, 0.1); 10],
        vec![(0.0, 0.0); 600],
        vec![(0.07, 0.0)],
        vec![(0.07, 0.1); 10],
    ]
    .concat();

    assert_eq!(priority_levels(&levels).last(), Some(&0.1));
}

#[test]
fn priority_audio_accepts_a_voice_that_became_quieter() {
    let levels = [
        vec![(0.5, 0.4); 10],
        vec![(0.5, 0.1); 10],
        vec![(0.0, 0.1); 100],
    ]
    .concat();

    assert_eq!(priority_levels(&levels).last(), Some(&0.1));
}

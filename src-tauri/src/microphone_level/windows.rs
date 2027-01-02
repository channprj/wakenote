use std::sync::Once;

use windows::Win32::Devices::FunctionDiscovery::PKEY_Device_FriendlyName;
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{
    eCapture, eConsole, IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator, DEVICE_STATE_ACTIVE,
};
use windows::Win32::System::Com::{
    CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree, STGM_READ,
};
use windows::core::PWSTR;

use super::{DeviceVolume, MicrophoneLevelError, MicrophoneVolumeBackend, SystemInputDevice};
use crate::live_capture::stable_input_device_id;

pub type PlatformVolumeBackend = WasapiInputVolumeBackend;

#[derive(Debug, Clone, Copy)]
pub struct WasapiInputVolumeBackend;

impl WasapiInputVolumeBackend {
    pub fn new() -> Self {
        Self
    }
}

impl Default for WasapiInputVolumeBackend {
    fn default() -> Self {
        Self::new()
    }
}

impl MicrophoneVolumeBackend for WasapiInputVolumeBackend {
    fn input_devices(&self) -> Result<Vec<SystemInputDevice>, MicrophoneLevelError> {
        with_com(|| unsafe { enumerate_capture_devices() })
    }

    fn default_input_uid(&self) -> Result<Option<String>, MicrophoneLevelError> {
        with_com(|| unsafe {
            let enumerator = device_enumerator()?;
            let device = enumerator
                .GetDefaultAudioEndpoint(eCapture, eConsole)
                .map_err(|error| backend_error("default input", error))?;
            Ok(Some(device_id(&device)?))
        })
    }

    fn read_volume(&self, uid: &str) -> Result<DeviceVolume, MicrophoneLevelError> {
        with_com(|| unsafe {
            let volume = endpoint_volume(uid)?;
            let scalar = volume
                .GetMasterVolumeLevelScalar()
                .map_err(|error| MicrophoneLevelError::VolumeUnavailable(error.to_string()))?;
            Ok(DeviceVolume {
                volume_percent: scalar_to_percent(scalar),
                writable: true,
            })
        })
    }

    fn write_volume(
        &self,
        uid: &str,
        volume_percent: u8,
    ) -> Result<DeviceVolume, MicrophoneLevelError> {
        with_com(|| unsafe {
            let volume = endpoint_volume(uid)?;
            volume
                .SetMasterVolumeLevelScalar(percent_to_scalar(volume_percent), std::ptr::null())
                .map_err(|error| MicrophoneLevelError::Backend(error.to_string()))?;
            let scalar = volume
                .GetMasterVolumeLevelScalar()
                .map_err(|error| MicrophoneLevelError::VolumeUnavailable(error.to_string()))?;
            Ok(DeviceVolume {
                volume_percent: scalar_to_percent(scalar),
                writable: true,
            })
        })
    }
}

fn with_com<T>(
    operation: impl FnOnce() -> Result<T, MicrophoneLevelError>,
) -> Result<T, MicrophoneLevelError> {
    static INIT: Once = Once::new();
    INIT.call_once(|| unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
    });
    operation()
}

unsafe fn device_enumerator() -> Result<IMMDeviceEnumerator, MicrophoneLevelError> {
    unsafe {
        CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
            .map_err(|error| backend_error("device enumerator", error))
    }
}

unsafe fn enumerate_capture_devices() -> Result<Vec<SystemInputDevice>, MicrophoneLevelError> {
    unsafe {
        let enumerator = device_enumerator()?;
        let collection = enumerator
            .EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE)
            .map_err(|error| backend_error("enumerate inputs", error))?;
        let count = collection
            .GetCount()
            .map_err(|error| backend_error("input count", error))?;
        let mut devices = Vec::new();
        for index in 0..count {
            let device = collection
                .Item(index)
                .map_err(|error| backend_error("input device", error))?;
            let uid = device_id(&device)?;
            let label = device_label(&device).unwrap_or_else(|| uid.clone());
            devices.push(SystemInputDevice {
                uid,
                label: label.clone(),
                legacy_cpal_id: Some(stable_input_device_id(index as usize, &label)),
            });
        }
        Ok(devices)
    }
}

unsafe fn endpoint_volume(uid: &str) -> Result<IAudioEndpointVolume, MicrophoneLevelError> {
    unsafe {
        let enumerator = device_enumerator()?;
        let device = find_device(&enumerator, uid)?;
        device
            .Activate::<IAudioEndpointVolume>(CLSCTX_ALL, None)
            .map_err(|error| MicrophoneLevelError::VolumeUnavailable(error.to_string()))
    }
}

unsafe fn find_device(
    enumerator: &IMMDeviceEnumerator,
    uid: &str,
) -> Result<IMMDevice, MicrophoneLevelError> {
    unsafe {
        if let Ok(device) = enumerator.GetDevice(&windows::core::HSTRING::from(uid)) {
            return Ok(device);
        }
        let collection = enumerator
            .EnumAudioEndpoints(eCapture, DEVICE_STATE_ACTIVE)
            .map_err(|error| backend_error("enumerate inputs", error))?;
        let count = collection
            .GetCount()
            .map_err(|error| backend_error("input count", error))?;
        for index in 0..count {
            let device = collection
                .Item(index)
                .map_err(|error| backend_error("input device", error))?;
            if device_id(&device)? == uid {
                return Ok(device);
            }
        }
        Err(MicrophoneLevelError::DeviceUnavailable(uid.to_string()))
    }
}

unsafe fn device_id(device: &IMMDevice) -> Result<String, MicrophoneLevelError> {
    unsafe {
        let id = device
            .GetId()
            .map_err(|error| backend_error("device id", error))?;
        pwstr_to_string(id).ok_or_else(|| MicrophoneLevelError::Backend("empty device id".into()))
    }
}

unsafe fn device_label(device: &IMMDevice) -> Option<String> {
    unsafe {
        let store = device.OpenPropertyStore(STGM_READ).ok()?;
        let value = store.GetValue(&PKEY_Device_FriendlyName).ok()?;
        let label = value.to_string();
        (!label.is_empty()).then_some(label)
    }
}

unsafe fn pwstr_to_string(value: PWSTR) -> Option<String> {
    unsafe {
        if value.is_null() {
            return None;
        }
        let text = value.to_string().ok();
        CoTaskMemFree(Some(value.0 as _));
        text.filter(|item| !item.is_empty())
    }
}

fn scalar_to_percent(scalar: f32) -> u8 {
    (scalar.clamp(0.0, 1.0) * 100.0).round() as u8
}

fn percent_to_scalar(percent: u8) -> f32 {
    f32::from(percent.min(100)) / 100.0
}

fn backend_error(operation: &'static str, error: windows::core::Error) -> MicrophoneLevelError {
    MicrophoneLevelError::Backend(format!("{operation}: {error}"))
}

use std::{
    sync::{Arc, Mutex, mpsc},
    thread::{self, JoinHandle},
};

use cpal::{
    Device, FromSample, I24, Sample, SampleFormat, SizedSample, Stream, StreamConfig, U24,
    traits::{DeviceTrait, HostTrait, StreamTrait},
};

/// Longest single recording that is kept.
pub const MAX_SECONDS: usize = 5 * 60;

pub struct Audio {
    pub mono: Vec<i16>,
    pub sample_rate: u32,
}

pub trait Recording: Send {
    fn finish(self: Box<Self>) -> Audio;
}

pub trait Microphone: Send + Sync {
    /// Dropping the recording releases the device.
    fn record(&self) -> Result<Box<dyn Recording>, String>;
}

/// The default input device at its current format. cpal opens WASAPI in shared
/// mode only, and keeping the device's own rate leaves a running DAW untouched.
pub struct SystemMicrophone;

struct SystemRecording {
    stop: Option<mpsc::Sender<()>>,
    thread: Option<JoinHandle<()>>,
    samples: Arc<Mutex<Vec<i16>>>,
    sample_rate: u32,
}

impl Microphone for SystemMicrophone {
    fn record(&self) -> Result<Box<dyn Recording>, String> {
        let samples = Arc::new(Mutex::new(Vec::new()));
        let sink = samples.clone();
        let (ready, started) = mpsc::channel();
        let (stop, stopped) = mpsc::channel::<()>();
        // Some platforms cannot move a stream between threads, so one thread owns it.
        let thread = thread::spawn(move || match open(sink) {
            Ok((stream, sample_rate)) => {
                let _ = ready.send(Ok(sample_rate));
                let _ = stopped.recv();
                drop(stream);
            }
            Err(err) => {
                let _ = ready.send(Err(err));
            }
        });
        let sample_rate = started.recv().map_err(|err| err.to_string())??;
        Ok(Box::new(SystemRecording {
            stop: Some(stop),
            thread: Some(thread),
            samples,
            sample_rate,
        }))
    }
}

fn open(sink: Arc<Mutex<Vec<i16>>>) -> Result<(Stream, u32), String> {
    let device = cpal::default_host()
        .default_input_device()
        .ok_or("no input device")?;
    let supported = device.default_input_config().map_err(|e| e.to_string())?;
    let format = supported.sample_format();
    let config: StreamConfig = supported.into();
    let stream = match format {
        SampleFormat::F32 => build::<f32>(&device, config, sink),
        SampleFormat::I16 => build::<i16>(&device, config, sink),
        SampleFormat::U16 => build::<u16>(&device, config, sink),
        SampleFormat::I32 => build::<i32>(&device, config, sink),
        SampleFormat::I24 => build::<I24>(&device, config, sink),
        SampleFormat::U24 => build::<U24>(&device, config, sink),
        other => Err(format!("unsupported sample format {other}")),
    }?;
    stream.play().map_err(|e| e.to_string())?;
    Ok((stream, config.sample_rate))
}

fn build<T: SizedSample>(
    device: &Device,
    config: StreamConfig,
    sink: Arc<Mutex<Vec<i16>>>,
) -> Result<Stream, String>
where
    i16: FromSample<T>,
{
    let channels = usize::from(config.channels.max(1));
    let limit = config.sample_rate as usize * MAX_SECONDS;
    device
        .build_input_stream(
            config,
            move |data: &[T], _: &_| {
                if let Ok(mut samples) = sink.lock() {
                    append_mono(&mut samples, data, channels, limit);
                }
            },
            |_| {},
            None,
        )
        .map_err(|e| e.to_string())
}

fn append_mono<T: SizedSample>(out: &mut Vec<i16>, data: &[T], channels: usize, limit: usize)
where
    i16: FromSample<T>,
{
    let room = limit.saturating_sub(out.len());
    out.extend(data.chunks_exact(channels).take(room).map(|frame| {
        let sum: i32 = frame.iter().map(|&s| i32::from(i16::from_sample(s))).sum();
        (sum / channels as i32) as i16
    }));
}

impl Recording for SystemRecording {
    fn finish(mut self: Box<Self>) -> Audio {
        self.release();
        Audio {
            mono: self
                .samples
                .lock()
                .map(|mut samples| std::mem::take(&mut *samples))
                .unwrap_or_default(),
            sample_rate: self.sample_rate,
        }
    }
}

impl SystemRecording {
    fn release(&mut self) {
        self.stop.take();
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

impl Drop for SystemRecording {
    fn drop(&mut self) {
        self.release();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn channels_are_mixed_down_and_recordings_are_bounded() {
        let mut out = vec![];
        append_mono(&mut out, &[100_i16, 300, -100, -300], 2, 10);
        assert_eq!(out, [200, -200]);
        append_mono(&mut out, &[1.0_f32, 1.0, 1.0, 1.0], 1, 3);
        assert_eq!(out, [200, -200, i16::MAX]);
        append_mono(&mut out, &[5_i16], 1, 3);
        assert_eq!(out.len(), 3);
    }

    #[test]
    fn twenty_four_bit_samples_become_16_bit() {
        let mut out = vec![];
        let signed = [0, 1 << 22, -(1 << 23)].map(|s| I24::new(s).unwrap());
        append_mono(&mut out, &signed, 1, 10);
        let unsigned = [1 << 23, 3 << 22, 0].map(|s| U24::new(s).unwrap());
        append_mono(&mut out, &unsigned, 1, 10);
        assert_eq!(out, [0, 16384, i16::MIN, 0, 16384, i16::MIN]);
    }
}

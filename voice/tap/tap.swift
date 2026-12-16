// What the computer plays, written to this program's output as sound the listener understands:
// 16 kHz, one channel, 16-bit, little-endian. It runs until it is stopped. Troubles go to its error output.
import AudioToolbox
import CoreAudio
import Foundation

let RATE = 16000.0

func fail(_ words: String) -> Never {
  FileHandle.standardError.write((words + "\n").data(using: .utf8)!)
  exit(1)
}

func check(_ status: OSStatus, _ doing: String) {
  if status != noErr { fail("\(doing): \(status)") }
}

/** The name Core Audio knows the machine's sound output by. */
func outputUID() -> String {
  var device = AudioObjectID(kAudioObjectUnknown)
  var size = UInt32(MemoryLayout<AudioObjectID>.size)
  var address = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultSystemOutputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
  check(AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &device), "Finding the sound output")
  var uid: CFString = "" as CFString
  size = UInt32(MemoryLayout<CFString>.size)
  address.mSelector = kAudioDevicePropertyDeviceUID
  check(withUnsafeMutablePointer(to: &uid) { AudioObjectGetPropertyData(device, &address, 0, nil, &size, $0) }, "Naming the sound output")
  return uid as String
}

// A tap on everything the machine plays, which goes on playing as before.
let description = CATapDescription(stereoGlobalTapButExcludeProcesses: [])
description.uuid = UUID()
description.muteBehavior = .unmuted
description.isPrivate = true
var tap = AudioObjectID(kAudioObjectUnknown)
check(AudioHardwareCreateProcessTap(description, &tap), "Tapping the sound")

var format = AudioStreamBasicDescription()
var formatSize = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
var formatAddress = AudioObjectPropertyAddress(mSelector: kAudioTapPropertyFormat, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
check(AudioObjectGetPropertyData(tap, &formatAddress, 0, nil, &formatSize, &format), "Reading the sound's form")
if format.mFormatFlags & kAudioFormatFlagIsFloat == 0 || format.mBitsPerChannel != 32 { fail("The sound is in a form this cannot read.") }

// A tap is read through a device made for it, which nothing else on the machine sees.
let output = outputUID()
let made: [String: Any] = [
  kAudioAggregateDeviceNameKey: "Tap",
  kAudioAggregateDeviceUIDKey: UUID().uuidString,
  kAudioAggregateDeviceMainSubDeviceKey: output,
  kAudioAggregateDeviceIsPrivateKey: true,
  kAudioAggregateDeviceIsStackedKey: false,
  kAudioAggregateDeviceTapAutoStartKey: true,
  kAudioAggregateDeviceSubDeviceListKey: [[kAudioSubDeviceUIDKey: output]],
  kAudioAggregateDeviceTapListKey: [[kAudioSubTapDriftCompensationKey: true, kAudioSubTapUIDKey: description.uuid.uuidString]],
]
var device = AudioObjectID(kAudioObjectUnknown)
check(AudioHardwareCreateAggregateDevice(made as CFDictionary, &device), "Making a device to read the tap")

// The channels are averaged into one, and the samples into fewer, until 16,000 are left of each second.
let from = format.mSampleRate
var sum: Float = 0
var count: Float = 0
var phase = 0.0
var out = [Int16]()
out.reserveCapacity(4096)

func take(_ sample: Float) {
  sum += sample
  count += 1
  phase += RATE
  if phase >= from {
    phase -= from
    out.append(Int16(max(-1, min(1, sum / count)) * 32767))
    sum = 0
    count = 0
  }
}

var reader: AudioDeviceIOProcID?
var sources = [DispatchSourceSignal]()
func end() -> Never {
  if let reader { AudioDeviceStop(device, reader) }
  AudioHardwareDestroyAggregateDevice(device)
  AudioHardwareDestroyProcessTap(tap)
  exit(0)
}
check(AudioDeviceCreateIOProcIDWithBlock(&reader, device, DispatchQueue(label: "tap")) { _, input, _, _, _ in
  let buffers = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input))
  guard let first = buffers.first, first.mData != nil else { return }
  out.removeAll(keepingCapacity: true)
  if buffers.count > 1 {
    // Each channel in a buffer of its own.
    let frames = Int(first.mDataByteSize) / 4
    let channels = buffers.compactMap { $0.mData?.assumingMemoryBound(to: Float.self) }
    for frame in 0..<frames {
      var all: Float = 0
      for channel in channels { all += channel[frame] }
      take(all / Float(channels.count))
    }
  } else {
    // The channels one after another in each frame.
    let channels = max(1, Int(first.mNumberChannels))
    let samples = first.mData!.assumingMemoryBound(to: Float.self)
    let frames = Int(first.mDataByteSize) / 4 / channels
    for frame in 0..<frames {
      var all: Float = 0
      for channel in 0..<channels { all += samples[frame * channels + channel] }
      take(all / Float(channels))
    }
  }
  // With no one left reading, this has nothing more to do.
  let written = out.withUnsafeBufferPointer { fwrite($0.baseAddress, 2, $0.count, stdout) }
  if written < out.count || fflush(stdout) != 0 { DispatchQueue.main.async { end() } }
}, "Reading the tap")
check(AudioDeviceStart(device, reader), "Starting to read")

signal(SIGPIPE, SIG_IGN)
for sign in [SIGINT, SIGTERM] {
  signal(sign, SIG_IGN)
  let source = DispatchSource.makeSignalSource(signal: sign, queue: .main)
  source.setEventHandler { end() }
  source.resume()
  sources.append(source)
}
dispatchMain()

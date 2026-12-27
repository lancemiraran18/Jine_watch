// Second way to play a video when the <video> tag can't open the Drive link itself, mostly .mkv:
// read the file with fetch, repackage it into MP4 pieces and hand them to the video.
// Nothing is re-encoded, so the browser still has to know the codecs inside the file.
import { ALL_FORMATS, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource, Input, Mp4OutputFormat, Output, StreamTarget, UrlSource }
  from 'https://cdn.jsdelivr.net/npm/mediabunny@1.66.8/dist/bundles/mediabunny.min.mjs';

const MSE = window.ManagedMediaSource || window.MediaSource;
const AHEAD = 30; // seconds downloaded past the playhead
const sleep = ms => new Promise(done => setTimeout(done, ms));
const HIGH10 = /^avc[13]\.(6e|7a|f4)/i;
console.assert(HIGH10.test('avc1.6e0028') && !HIGH10.test('avc1.640028'), 'HIGH10 is broken');
const NAMES = { avc: 'H.264', hevc: 'HEVC (H.265)', av1: 'AV1', vp8: 'VP8', vp9: 'VP9', aac: 'AAC', ac3: 'Dolby AC-3', eac3: 'Dolby E-AC-3', dts: 'DTS', truehd: 'TrueHD' };

async function describe(track) {
  if (!track) return null;
  const codec = await track.getCodec(), string = codec && await track.getCodecParameterString();
  // High 10 and above: anime releases use it a lot, and Firefox on Windows can't decode it
  const name = HIGH10.test(string) ? '10-bit H.264 (Hi10P)' : NAMES[codec] || codec?.toUpperCase() || 'unknown';
  return { track, codec, string, name, playable: !!string && MSE.isTypeSupported(`video/mp4; codecs="${string}"`) };
}

// Resolves to { stop, about } once the video has a source, rejects if this way can't work either.
export async function repackage(vid, url, warn) {
  if (!MSE) throw new Error('This browser is too old to play this file.');
  const source = new UrlSource(url, { getRetryDelay: tries => tries < 3 ? tries : null, handleUnhandledError: () => {} });
  const input = new Input({ formats: ALL_FORMATS, source });
  try {
    return await attach(input, vid, warn);
  } catch (e) {
    input.dispose();
    throw e;
  }
}

async function attach(input, vid, warn) {
  const video = await describe(await input.getPrimaryVideoTrack());
  if (!video) throw new Error('This file has no video in it.');
  if (!video.playable) throw new Error(`This browser can’t decode ${video.name} video.`);
  let audio = await describe(await input.getPrimaryAudioTrack());
  if (audio && !audio.playable) {
    // dual-audio files often have a second track the browser can play
    for (const track of await input.getAudioTracks()) {
      const other = await describe(track);
      if (other.playable) { audio = other; break; }
    }
  }
  const about = `${video.name} video, ${audio ? audio.name : 'no'} audio`;
  if (audio && !audio.playable) {
    warn(`No sound: this browser can’t play ${audio.name} audio. Convert the audio to AAC.`);
    audio = null;
  }
  const duration = await input.getDurationFromMetadata() ?? await input.computeDuration();

  const media = new MSE(), src = URL.createObjectURL(media);
  vid.disableRemotePlayback = true; // iPhone requires it for ManagedMediaSource
  vid.src = src;
  await new Promise(open => media.addEventListener('sourceopen', open, { once: true }));
  const buffer = media.addSourceBuffer(`video/mp4; codecs="${[video, audio].filter(Boolean).map(x => x.string).join(', ')}"`);
  media.duration = duration;

  let run = 0, queue = Promise.resolve(), timer, started = false, broken = false, keys = [];
  // a SourceBuffer does one thing at a time, so every change waits its turn
  const change = job => { const done = queue.then(job); queue = done.catch(() => {}); return done; };
  const updated = () => new Promise(done => buffer.addEventListener('updateend', done, { once: true }));
  const remove = async (from, to) => { buffer.remove(from, to); await updated(); };
  // where the downloaded stretch around time t ends, or undefined if t isn't downloaded
  const endOf = t => {
    const b = buffer.buffered;
    for (let i = 0; i < b.length; i++) if (t >= b.start(i) - 0.25 && t < b.end(i)) return b.end(i);
  };

  // shortcut: one group of pictures bigger than the browser's whole video memory (~100 MB) would stall,
  // split the appends if such a file ever shows up.
  const append = (id, data) => change(async () => {
    while (id === run) {
      // remove() takes the whole group up to the next key frame, so only cut at a key frame already watched
      const cut = keys.findLast(t => t <= vid.currentTime - 10);
      if (buffer.buffered.length && cut > buffer.buffered.start(0) + 1) await remove(0, cut);
      try {
        buffer.appendBuffer(data);
        await updated();
        started = true;
        // the first picture can start a fraction of a second late, which would stall at 0:00
        const b = buffer.buffered;
        if (b.length && vid.currentTime < b.start(0) && b.start(0) - vid.currentTime < 1) vid.currentTime = b.start(0);
        return;
      } catch (e) {
        if (e.name !== 'QuotaExceededError') throw e;
        await sleep(1000); // browser memory is full: wait until more has been watched
      }
    }
  });

  // download and repackage from the key frame at or before `from`, until replaced by a newer run
  const pump = async (id, from) => {
    const videoSink = new EncodedPacketSink(video.track), audioSink = audio && new EncodedPacketSink(audio.track);
    const exact = { verifyKeyPackets: true };
    let v = await videoSink.getKeyPacket(from, exact) ?? await videoSink.getFirstPacket(exact);
    let a = audioSink && (await audioSink.getPacket(v.timestamp) ?? await audioSink.getFirstPacket());
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: 'fragmented' }),
      target: new StreamTarget(new WritableStream({ write: chunk => append(id, chunk.data) }))
    });
    const videoOut = new EncodedVideoPacketSource(video.codec), audioOut = audio && new EncodedAudioPacketSource(audio.codec);
    output.addVideoTrack(videoOut);
    if (audio) output.addAudioTrack(audioOut);
    await output.start();
    const videoMeta = { decoderConfig: await video.track.getDecoderConfig() };
    const audioMeta = audio && { decoderConfig: await audio.track.getDecoderConfig() };
    while ((v || a) && id === run) {
      if ((endOf(vid.currentTime) ?? 0) - vid.currentTime > AHEAD) await sleep(500);
      else if (v && (!a || v.timestamp <= a.timestamp)) {
        if (v.type === 'key') keys.push(v.timestamp);
        await videoOut.add(v, videoMeta);
        if (!(v = await videoSink.getNextPacket(v))) videoOut.close();
      } else {
        await audioOut.add(a, audioMeta);
        if (!(a = await audioSink.getNextPacket(a))) audioOut.close();
      }
    }
    if (id !== run) return output.cancel();
    await output.finalize();
    await change(() => { if (id === run && media.readyState === 'open') media.endOfStream(); });
  };

  const play = from => {
    const id = ++run;
    broken = false;
    keys = [];
    clearTimeout(timer);
    change(async () => {
      if (id !== run) return;
      if (media.readyState === 'open') buffer.abort(); // drop a half-sent piece of the old position
      if (buffer.buffered.length) await remove(0, Infinity);
    });
    pump(id, from).catch(e => {
      if (id !== run) return;
      console.error(e);
      // nothing to watch yet: raise the video's error so the player tries its next way
      if (!started) return change(() => { if (media.readyState === 'open') media.endOfStream('network'); });
      broken = true;
      warn('The download stopped. It tries again when playback gets there.');
    });
  };

  const onSeek = () => {
    if (endOf(vid.currentTime) !== undefined) return;
    run++; // stop the old download now, start the new one once the slider settles
    clearTimeout(timer);
    timer = setTimeout(() => play(vid.currentTime), 200);
  };
  const onWait = () => { if (broken) play(vid.currentTime); };
  vid.addEventListener('seeking', onSeek);
  vid.addEventListener('waiting', onWait);
  play(0);

  return {
    about,
    stop() {
      run++;
      clearTimeout(timer);
      vid.removeEventListener('seeking', onSeek);
      vid.removeEventListener('waiting', onWait);
      URL.revokeObjectURL(src);
      input.dispose();
    }
  };
}

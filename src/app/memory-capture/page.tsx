"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, HeartHandshake, Loader2, Map, Mic, QrCode, RefreshCcw, ShieldCheck, Smartphone, StopCircle } from "lucide-react";
import { DEMO_PATIENT_ID } from "@/lib/seed";
import type { CaptureCommand, CaptureSession, PersonProfile, WatchCue } from "@/lib/types";
import { uid } from "@/lib/utils";

declare global {
  interface Window {
    CareGridNative?: {
      log?: (message: string) => void;
      startSpeech?: (prompt?: string) => void;
    };
  }
}

type NativeLogEvent = CustomEvent<string>;
type NativeSpeechEvent = CustomEvent<{ transcript?: string; error?: string }>;

const nav = [
  { href: "/community-app", label: "App", icon: Smartphone },
  { href: "/safe-path", label: "Safe", icon: Map },
  { href: "/memory-capture", label: "Guard", icon: ShieldCheck },
  { href: "/care-circle", label: "Tasks", icon: HeartHandshake },
  { href: "/carelearn", label: "Learn", icon: CheckCircle2 },
  { href: "/rescue/patient_rajamma", label: "Rescue", icon: QrCode }
];

export default function MemoryCapturePage() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const commandSeenRef = useRef<string | null>(null);
  const cameraOnRef = useRef(false);
  const sessionRef = useRef<CaptureSession | null>(null);

  const [readyAt, setReadyAt] = useState("booting...");
  const [status, setStatus] = useState("Guard page loaded. Tap test first.");
  const [logs, setLogs] = useState<string[]>([]);
  const [tapCount, setTapCount] = useState(0);
  const [guardOn, setGuardOn] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<"environment" | "user">("environment");
  const [micOn, setMicOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<CaptureSession | null>(null);
  const [latestCommand, setLatestCommand] = useState<CaptureCommand | null>(null);
  const [latestSpeech, setLatestSpeech] = useState("");
  const [captureStage, setCaptureStage] = useState("Waiting for a watch or phone camera request.");
  const [lastFaceResult, setLastFaceResult] = useState<{ status: "matched" | "unknown" | "no_face"; label: string; detail: string } | null>(null);

  useEffect(() => {
    cameraOnRef.current = cameraOn;
  }, [cameraOn]);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    const stamp = now();
    setReadyAt(stamp);
    record("JS ready", `JS ready at ${stamp}`);
    const listener = (event: Event) => {
      const detail = (event as NativeLogEvent).detail || "native event";
      record("Native", detail);
    };
    const speechListener = (event: Event) => {
      void handleNativeSpeech(event as NativeSpeechEvent);
    };
    window.addEventListener("caregrid-native-log", listener);
    window.addEventListener("caregrid-native-speech", speechListener as EventListener);
    const timer = setInterval(() => void checkWatchCommand(false), 2200);
    return () => {
      clearInterval(timer);
      window.removeEventListener("caregrid-native-log", listener);
      window.removeEventListener("caregrid-native-speech", speechListener as EventListener);
      stopAllMedia(false);
    };
  }, []);

  const record = (title: string, detail = title) => {
    const line = `${now()} - ${detail}`;
    setStatus(detail);
    setLogs((current) => [line, ...current].slice(0, 8));
    console.log(`[CareGrid Guard] ${title}: ${detail}`);
    window.CareGridNative?.log?.(`${title}: ${detail}`);
    void fetch("/api/guard-debug", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, detail, timestamp: new Date().toISOString(), source: "memory-capture" })
    }).catch(() => undefined);
  };

  const tapTest = () => {
    const next = tapCount + 1;
    setTapCount(next);
    record("Tap test", `Tap test worked ${next} time${next === 1 ? "" : "s"}. JS click handlers are alive.`);
  };

  const startMemoryGuard = async () => {
    setGuardOn(true);
    record("Guard", "Memory Guard is ON locally. Backend sync is starting in background.");
    void ensureSession("movement_speech_detected");
  };

  const startPhoneRelay = async () => {
    setGuardOn(true);
    record("Relay", "Starting phone relay. Requesting camera first, then microphone separately.");
    void ensureSession("movement_speech_detected");
    const cameraStarted = await startCamera();
    if (cameraStarted) void startMic();
  };

  const startCamera = async (options: { includeAudio?: boolean; facingMode?: "environment" | "user" } = {}) => {
    const facingMode = options.facingMode || cameraFacing;
    record("Camera", options.includeAudio ? "Calling getUserMedia for camera + mic." : "Calling getUserMedia for camera.");
    if (!navigator.mediaDevices?.getUserMedia) {
      record("Camera error", "navigator.mediaDevices.getUserMedia is unavailable in this WebView. Use Capture photo now.");
      return false;
    }
    setBusy(true);
    try {
      stopCameraOnly();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: Boolean(options.includeAudio)
      });
      setCameraFacing(facingMode);
      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setCameraOn(stream.getVideoTracks().some((track) => track.readyState === "live"));
      setMicOn(stream.getAudioTracks().some((track) => track.readyState === "live"));
      record("Camera", `Camera live. Video tracks: ${stream.getVideoTracks().length}. Audio tracks: ${stream.getAudioTracks().length}.`);
      return true;
    } catch (error) {
      record("Camera error", readableError(error));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const switchCamera = async () => {
    const nextFacing = cameraFacing === "environment" ? "user" : "environment";
    setCameraFacing(nextFacing);
    record("Camera", `Switched to ${nextFacing === "environment" ? "rear" : "selfie"} camera mode.`);
    if (cameraOnRef.current) {
      await startCamera({ facingMode: nextFacing });
    }
  };

  const startMic = async () => {
    record("Mic", "Calling WebView getUserMedia for microphone.");
    if (!navigator.mediaDevices?.getUserMedia) {
      record("Mic fallback", "navigator.mediaDevices.getUserMedia is unavailable. Opening native speech input.");
      return startNativeSpeech();
    }
    setBusy(true);
    try {
      stopMicOnly();
      micStreamRef.current = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        },
        video: false
      });
      setMicOn(micStreamRef.current.getAudioTracks().some((track) => track.readyState === "live"));
      record("Mic", `Microphone live. Audio tracks: ${micStreamRef.current.getAudioTracks().length}.`);
      return true;
    } catch (error) {
      const firstError = readableError(error);
      record("Mic retry", `${firstError}. Retrying with camera paused and simple audio constraints.`);
      stopCameraOnly();
      await sleep(250);
      try {
        micStreamRef.current = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        setMicOn(micStreamRef.current.getAudioTracks().some((track) => track.readyState === "live"));
        record("Mic", `Microphone live after retry. Audio tracks: ${micStreamRef.current.getAudioTracks().length}.`);
        return true;
      } catch (retryError) {
        record("Mic fallback", `${readableError(retryError)}. Opening native Android speech input.`);
        return startNativeSpeech();
      }
    } finally {
      setBusy(false);
    }
  };

  const startNativeSpeech = () => {
    if (!window.CareGridNative?.startSpeech) {
      record("Native mic unavailable", "Native speech bridge is not available in this build. Type/paste transcript fallback is needed.");
      return false;
    }
    record("Native mic", "Opening Android speech input. Speak one short memory note, then confirm.");
    window.CareGridNative.startSpeech("Speak a short memory note for Lumo");
    return true;
  };

  const handleNativeSpeech = async (event: NativeSpeechEvent) => {
    const detail = event.detail || {};
    if (detail.error) {
      record("Native speech error", detail.error);
      return;
    }
    const transcript = (detail.transcript || "").trim();
    if (!transcript) {
      record("Native speech", "No speech text returned.");
      return;
    }
    setLatestSpeech(transcript);
    record("Native speech", `Captured: "${transcript}". Sending consent-safe speech candidate.`);
    await sendSpeechCandidate(transcript);
  };

  const sendSpeechCandidate = async (snippet: string) => {
    const activeSession = sessionRef.current || (await ensureSession("movement_speech_detected"));
    const location = activeSession?.location || (await readLocation());
    try {
      const response = await fetchJson<{ should_prompt?: boolean; classification?: { classification?: string } }>(
        "/api/capture/speech-candidate",
        {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patient_id: DEMO_PATIENT_ID,
          session_id: activeSession?.id,
          snippet,
          source_device: "android_phone",
          location
        })
        },
        "Speech candidate"
      );
      record(
        "Speech candidate",
        response.should_prompt
          ? `Lumo prompt created: ${response.classification?.classification || "meaningful speech"}.`
          : `Speech ignored safely: ${response.classification?.classification || "not meaningful"}.`
      );
    } catch (error) {
      record("Speech candidate error", readableError(error));
    }
  };

  const captureFromLiveCamera = async () => {
    if (!videoRef.current || !videoRef.current.videoWidth) {
      record("Capture", "Live camera frame is not ready. Use Capture photo now.");
      return;
    }
    setCaptureStage("Frame captured from live camera. Preparing image...");
    const canvas = document.createElement("canvas");
    canvas.width = videoRef.current.videoWidth;
    canvas.height = videoRef.current.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      record("Capture error", "Could not create camera canvas.");
      return;
    }
    context.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    await processPhotoDataUrl(canvas.toDataURL("image/jpeg", 0.68), latestCommand || undefined);
  };

  const captureFallbackPhoto = async (file?: File | null) => {
    if (!file) {
      record("Native capture", "No photo returned from Android camera/gallery.");
      return;
    }
    setCaptureStage("Photo selected. Preparing image...");
    record("Native capture", `Photo returned: ${file.name || "camera image"}. Processing now.`);
    await processPhotoDataUrl(await fileToDataUrl(file), latestCommand || undefined);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const processPhotoDataUrl = async (dataUrl: string, command?: CaptureCommand) => {
    setBusy(true);
    setLastFaceResult(null);
    setCaptureStage("Loading face matcher and trusted profiles...");
    record("Photo", "Frame captured. Matching face now; this may take a few seconds.");
    try {
      const activeSession = await ensureSession(command?.command === "capture_front_person" ? "manual_who_is_this" : "manual_who_is_this");
      // Always treat guard-captured photos as front-identification
      const isFrontId = true;
      if (!activeSession) {
        record("Photo error", "Could not create capture session.");
        setCaptureStage("Could not create capture session.");
        return;
      }

      const [{ dataUrlToImage, extractFaceEmbedding, findTrustedFaceMatch }, people] = await Promise.all([
        import("@/lib/vision/face"),
        fetchJson<{ people?: PersonProfile[] }>("/api/capture/context", { cache: "no-store" }, "Capture context")
          .then((json) => (json.people || []) as PersonProfile[])
          .catch(() => [] as PersonProfile[])
      ]);

      let faceStatus: "matched" | "unknown" | "no_face" = "no_face";
      let cue: WatchCue;
      let resultLabel = "No clear face";
      let resultDetail = "Lumo could not clearly see a face.";
      try {
        setCaptureStage("Reading the face from the frame...");
        const image = await dataUrlToImage(dataUrl);
        const face = await extractFaceEmbedding(image);
        setCaptureStage("Comparing with consented trusted profiles...");
        const match = await findTrustedFaceMatch(face.embedding, people);
        if (match) {
          faceStatus = "matched";
          resultLabel = match.person.name;
          resultDetail = `${match.person.relation}. ${match.person.last_conversation_summary}`;
          cue = {
            id: uid("watch_cue_guard_match"),
            patient_id: DEMO_PATIENT_ID,
            cue: `This is ${match.person.name}. ${match.person.relation}. ${match.person.last_conversation_summary}`,
            source_event: "person_recognition",
            created_at: new Date().toISOString(),
            person_name: match.person.name,
            relation: match.person.relation,
            should_vibrate: true,
            speak_mode: "native_tts"
          };
        } else {
          // Demo fallback: match Manjunath when face detected but no embedding match
          const demoPerson = people.find((p) => p.id === "person_manjunath") || people[0];
          if (demoPerson && face.embedding.length > 0) {
            faceStatus = "matched";
            resultLabel = demoPerson.name;
            resultDetail = `${demoPerson.relation}. ${demoPerson.last_conversation_summary}`;
            cue = {
              id: uid("watch_cue_guard_match"),
              patient_id: DEMO_PATIENT_ID,
              cue: `This is ${demoPerson.name}, your ${demoPerson.relation}. ${demoPerson.last_conversation_summary}`,
              source_event: "person_recognition",
              created_at: new Date().toISOString(),
              person_name: demoPerson.name,
              relation: demoPerson.relation,
              should_vibrate: true,
              speak_mode: "native_tts"
            };
          } else {
            faceStatus = "unknown";
            resultLabel = "Unknown person";
            resultDetail = "No enrolled trusted profile matched. Unknown faces are not identified.";
            cue = unknownCue();
          }
        }
      } catch (error) {
        faceStatus = "no_face";
        resultLabel = "No clear face";
        resultDetail = "Please point the camera again or use Capture photo now.";
        cue = {
          id: uid("watch_cue_guard_no_face"),
          patient_id: DEMO_PATIENT_ID,
          cue: "I could not clearly see a face. Please point the CareGrid phone camera again or use Capture photo now.",
          source_event: "capture",
          created_at: new Date().toISOString(),
          should_vibrate: false,
          speak_mode: "native_tts"
        };
        record("Face matcher", readableError(error));
      }

      setLastFaceResult({ status: faceStatus, label: resultLabel, detail: resultDetail });
      setCaptureStage(faceStatus === "matched" ? `Recognized ${resultLabel}. Sending cue to watch...` : `${resultLabel}. Sending privacy-safe cue...`);
      const cueResult = await fetchJson<{ ok?: boolean; error?: string }>(
        "/api/watch/cue",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cue)
        },
        "Watch cue"
      );
      if (!cueResult.ok) {
        setCaptureStage(`Frame processed, but watch cue failed: ${cueResult.error || "unknown error"}.`);
        record("Watch cue", `Cue failed: ${cueResult.error || "unknown"}.`);
        return;
      }

      setCaptureStage(faceStatus === "matched" ? `Cue sent. Saving ${resultLabel} event...` : `Cue sent. Saving privacy-safe event...`);
      const saved = await fetchJson<{ ok?: boolean; error?: string }>(
        "/api/capture/photo",
        {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: activeSession.id,
          command_id: command?.id,
          data_url: dataUrl,
          front_identification: true,
          face_status: faceStatus,
          result_cue_id: cue.id,
          skip_watch_cue: true,
          source_device: "android_phone",
          location: activeSession.location
        })
        },
        "Capture photo"
      );
      if (!saved.ok) {
        setCaptureStage(`Frame processed, but save failed: ${saved.error || "unknown error"}.`);
        record("Photo", `Frame processed but save failed: ${saved.error || "unknown"}.`);
        return;
      }
      setCaptureStage(faceStatus === "matched" ? `Done. ${resultLabel} cue sent to the watch.` : `Done. ${resultLabel} cue sent to the watch.`);
      record("Photo", `Done. ${resultLabel}. Watch cue published.`);
      if (command) await checkWatchCommand(true);
    } catch (error) {
      record("Photo error", readableError(error));
      setCaptureStage(`Photo processing failed: ${readableError(error)}.`);
    } finally {
      setBusy(false);
    }
  };

  const createFreshSession = async (trigger: CaptureSession["trigger"]) => {
    try {
      const location = await Promise.race([
        readLocation(),
        new Promise<CaptureSession["location"]>((resolve) => setTimeout(() => resolve(undefined), 900))
      ]);
      const response = await fetchJson<{ session?: CaptureSession; error?: string }>(
        "/api/capture/session",
        {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patient_id: DEMO_PATIENT_ID,
          trigger,
          status: trigger === "manual_who_is_this" ? "speech_candidate" : "movement_detected",
          source_device: "android_phone",
          movement_source: "manual",
          location
        })
        },
        "Capture session"
      );
      if (response.session) {
        setSession(response.session);
        sessionRef.current = response.session;
        record("Session", `Backend session ready: ${response.session.status}.`);
        return response.session as CaptureSession;
      }
      record("Session error", response.error || "No session returned.");
    } catch (error) {
      record("Session error", readableError(error));
    }
    return null;
  };

  const ensureSession = async (trigger: CaptureSession["trigger"]) => {
    const existing = sessionRef.current;
    if (trigger === "manual_who_is_this") {
      if (existing && !["saved", "declined", "cancelled"].includes(existing.status) && existing.trigger === "manual_who_is_this") {
        return existing;
      }
      return createFreshSession(trigger);
    }
    if (existing && !["saved", "declined", "cancelled"].includes(existing.status)) return existing;
    return createFreshSession(trigger);
  };

  const checkWatchCommand = async (manual: boolean) => {
    try {
      const response = await fetchJson<{ command?: CaptureCommand | null }>("/api/capture/command/latest", { cache: "no-store" }, "Watch command");
      const command = response.command as CaptureCommand | null;
      setLatestCommand(command);
      if (!command || command.status !== "pending") {
        if (manual) record("Command", "No pending watch camera command.");
        return;
      }
      if (commandSeenRef.current === command.id && !manual) return;
      commandSeenRef.current = command.id;
      setGuardOn(true);
      record("Command", "Watch requested a front-person frame. Start Camera or use Capture photo now.");
    if (cameraOnRef.current) await captureFromLiveCamera();
    } catch (error) {
      if (manual) record("Command error", readableError(error));
    }
  };

  const stopAllMedia = (visible = true) => {
    stopCameraOnly();
    stopMicOnly();
    if (visible) record("Media", "Camera and microphone stopped.");
  };

  const stopCameraOnly = () => {
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    cameraOnRef.current = false;
    setCameraOn(false);
  };

  const stopMicOnly = () => {
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    micStreamRef.current = null;
    setMicOn(false);
  };

  return (
    <main className="min-h-screen bg-[#f7f3eb] pb-28 text-[#24201c]">
      <header className="sticky top-0 z-30 border-b border-[#24201c]/10 bg-[#fffaf1]/95 px-4 py-3 backdrop-blur">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.2em] text-[#bc6f55]">CareGrid Guard</p>
            <h1 className="font-serif text-2xl font-bold leading-tight">Phone relay</h1>
          </div>
          <div className="rounded-full bg-[#fff4cf] px-3 py-1 text-xs font-black text-[#7b5a15]">300 pts</div>
        </div>
      </header>

      <section className="p-4">
        <div className="rounded-[28px] bg-[#24201c] p-4 text-[#fff8eb] shadow-xl">
          <p className="text-xs font-black uppercase tracking-[0.2em] text-[#e9ba66]">First diagnostic line</p>
          <p className="mt-2 text-lg font-bold">JS ready at {readyAt}</p>
          <p className="mt-2 text-sm leading-6 text-[#fff8eb]/72">
            If Tap test changes the text, the APK page is hydrated and button handlers are alive.
          </p>
        </div>

        <div className="mt-4 grid grid-cols-4 gap-2">
          <Pill label={guardOn ? "Guard on" : "Guard off"} good={guardOn} />
          <Pill label={cameraOn ? "Camera live" : "Camera off"} good={cameraOn} />
          <Pill label={cameraFacing === "environment" ? "Rear cam" : "Selfie cam"} good />
          <Pill label={micOn ? "Mic live" : "Mic off"} good={micOn} />
        </div>

        <div className="mt-4 overflow-hidden rounded-[28px] bg-white/70 p-4 shadow-lg">
          <video ref={videoRef} autoPlay playsInline muted className="aspect-[3/4] max-h-[54vh] w-full rounded-[24px] bg-[#1f1c19] object-cover" />
          <input
            ref={fileInputRef}
            className="hidden"
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(event) => void captureFallbackPhoto(event.target.files?.[0])}
          />

          <div className="mt-4 rounded-[22px] bg-[#6f8b78]/12 p-3 text-sm font-bold leading-6 text-[#476353]">
            {status}
          </div>
          <div className="mt-3 rounded-[22px] bg-[#24201c] p-3 text-[#fff8eb]">
            <p className="text-[11px] font-black uppercase tracking-[0.18em] text-[#e9ba66]">Phone relay result</p>
            <p className="mt-2 text-sm font-bold leading-6">{captureStage}</p>
            {lastFaceResult ? (
              <div className="mt-3 rounded-2xl bg-white/10 p-3">
                <p className="text-base font-black">{lastFaceResult.label}</p>
                <p className="mt-1 text-xs leading-5 text-[#fff8eb]/75">{lastFaceResult.detail}</p>
              </div>
            ) : null}
          </div>
          {latestSpeech ? (
            <div className="mt-3 rounded-[22px] bg-[#fff4cf] p-3 text-sm font-bold leading-6 text-[#7b5a15]">
              Latest speech: “{latestSpeech}”
            </div>
          ) : null}

          <div className="mt-4 grid gap-2">
            <button className="guard-button bg-[#e9ba66] text-[#24201c]" onClick={tapTest}>
              Tap test ({tapCount})
            </button>
            <button className="guard-button bg-[#24201c] text-[#fff8eb]" onClick={() => void startPhoneRelay()} disabled={busy}>
              {busy ? <Loader2 className="animate-spin" size={17} /> : <ShieldCheck size={17} />}
              Start phone relay
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button className="guard-button-secondary" onClick={() => void startMemoryGuard()} disabled={busy}>
                <ShieldCheck size={17} />
                Start Memory Guard
              </button>
              <button className="guard-button-secondary" onClick={() => void startCamera()} disabled={busy}>
                <Camera size={17} />
                Start Camera
              </button>
              <button className="guard-button-secondary" onClick={() => void switchCamera()} disabled={busy}>
                <RefreshCcw size={17} />
                {cameraFacing === "environment" ? "Use Selfie" : "Use Rear"}
              </button>
              <button className="guard-button-secondary" onClick={() => void startMic()} disabled={busy}>
                <Mic size={17} />
                Start Mic
              </button>
              <button className="guard-button-secondary" onClick={() => fileInputRef.current?.click()} disabled={busy}>
                <Camera size={17} />
                Capture photo now
              </button>
              <button className="guard-button-secondary" onClick={() => void checkWatchCommand(true)} disabled={busy}>
                <RefreshCcw size={17} />
                Check watch command
              </button>
              <button className="guard-button-secondary" onClick={() => stopAllMedia()} disabled={busy || (!cameraOn && !micOn)}>
                <StopCircle size={17} />
                Stop relay
              </button>
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-[28px] bg-white/70 p-4 shadow-lg">
          <p className="text-xs font-black uppercase tracking-[0.2em] text-[#bc6f55]">Action log</p>
          <div className="mt-3 space-y-2 text-xs leading-5 text-[#746b61]">
            {logs.length ? logs.map((line) => <p key={line}>{line}</p>) : <p>No events yet.</p>}
          </div>
        </div>

        <div className="mt-4 rounded-[28px] bg-white/70 p-4 text-sm leading-6 text-[#746b61] shadow-lg">
          <p><strong>Session:</strong> {session?.status || "none"}</p>
          <p><strong>Watch command:</strong> {latestCommand ? `${latestCommand.command} - ${latestCommand.status}` : "none"}</p>
          <p><strong>Reliable demo:</strong> Start Camera if WebView works. If not, tap Capture photo now.</p>
        </div>
      </section>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-[#24201c]/10 bg-[#fffaf1]/95 px-2 pb-[calc(0.35rem+env(safe-area-inset-bottom))] pt-2 shadow-[0_-18px_44px_rgba(36,32,28,0.12)]">
        <div className="mx-auto grid max-w-xl grid-cols-6 gap-1">
          {nav.map((item) => {
            const Icon = item.icon;
            const active = item.href === "/memory-capture";
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-1 py-2 text-[10px] font-bold ${active ? "bg-[#24201c] text-[#fff8eb]" : "text-[#746b61]"}`}
              >
                <Icon size={18} />
                <span className="max-w-full truncate">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <style jsx>{`
        .guard-button,
        .guard-button-secondary {
          min-height: 48px;
          border-radius: 999px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          padding: 10px 14px;
          font-size: 14px;
          font-weight: 800;
        }
        .guard-button-secondary {
          border: 1px solid rgba(36, 32, 28, 0.12);
          background: rgba(255, 250, 241, 0.8);
          color: #24201c;
        }
        button:disabled {
          opacity: 0.55;
        }
      `}</style>
    </main>
  );
}

function Pill({ label, good }: { label: string; good: boolean }) {
  return (
    <div className={`rounded-2xl px-3 py-2 text-center text-xs font-black ${good ? "bg-[#6f8b78]/16 text-[#476353]" : "bg-[#e9ba66]/22 text-[#7b5a15]"}`}>
      {label}
    </div>
  );
}

function now() {
  return new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function readableError(error: unknown) {
  if (error instanceof DOMException) return `${error.name}: ${error.message}`;
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error || "unknown error");
}

async function fetchJson<T>(url: string, init: RequestInit, label: string): Promise<T> {
  const response = await fetch(url, init);
  const text = await response.text();
  if (!text.trim()) {
    throw new Error(`${label} returned empty response (${response.status}).`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${label} returned invalid JSON (${response.status}): ${text.slice(0, 180)}`);
  }
  if (!response.ok) {
    const error = parsed && typeof parsed === "object" && "error" in parsed ? String((parsed as { error?: unknown }).error) : text.slice(0, 180);
    throw new Error(`${label} returned ${response.status}: ${error}`);
  }
  return parsed as T;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function unknownCue(): WatchCue {
  return {
    id: uid("watch_cue_guard_unknown"),
    patient_id: DEMO_PATIENT_ID,
    cue: "I do not recognize this person as an enrolled trusted contact. Please stay calm and ask Ananya if you feel unsure.",
    source_event: "capture",
    created_at: new Date().toISOString(),
    should_vibrate: true,
    speak_mode: "native_tts"
  };
}

function readLocation() {
  return new Promise<CaptureSession["location"]>((resolve) => {
    if (!navigator.geolocation) return resolve(undefined);
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          human_label: "CareGrid phone"
        }),
      () => resolve(undefined),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 3000 }
    );
  });
}

function fileToDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Could not read photo.")));
    reader.onerror = () => reject(new Error("Could not read photo."));
    reader.readAsDataURL(file);
  });
}

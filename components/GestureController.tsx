
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { TreeMode } from '../types';

interface GestureControllerProps {
  onModeChange: (mode: TreeMode) => void;
  currentMode: TreeMode;
  onHandPosition?: (x: number, y: number, detected: boolean) => void;
  onTwoHandsDetected?: (detected: boolean) => void;
}

export const GestureController: React.FC<GestureControllerProps> = ({
  onModeChange,
  currentMode,
  onHandPosition,
  onTwoHandsDetected,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const handLandmarkerRef = useRef<HandLandmarker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationFrameIdRef = useRef<number | null>(null);
  const requestIdRef = useRef(0);
  const isMountedRef = useRef(true);

  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isHandDetected, setIsHandDetected] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [gestureStatus, setGestureStatus] = useState<string>("正在启动手势识别...");

  const lastModeRef = useRef<TreeMode>(currentMode);
  const onModeChangeRef = useRef(onModeChange);
  const onHandPositionRef = useRef(onHandPosition);
  const onTwoHandsDetectedRef = useRef(onTwoHandsDetected);

  // Debounce logic refs
  const openFrames = useRef(0);
  const closedFrames = useRef(0);
  const CONFIDENCE_THRESHOLD = 5; // Number of consecutive frames to confirm gesture

  useEffect(() => {
    lastModeRef.current = currentMode;
  }, [currentMode]);

  useEffect(() => {
    onModeChangeRef.current = onModeChange;
    onHandPositionRef.current = onHandPosition;
    onTwoHandsDetectedRef.current = onTwoHandsDetected;
  }, [onModeChange, onHandPosition, onTwoHandsDetected]);

  const detectGesture = useCallback((landmarks: any[]) => {
    const wrist = landmarks[0];
    const palmCenterX =
      (landmarks[0].x + landmarks[5].x + landmarks[9].x + landmarks[13].x + landmarks[17].x) / 5;
    const palmCenterY =
      (landmarks[0].y + landmarks[5].y + landmarks[9].y + landmarks[13].y + landmarks[17].y) / 5;

    if (onHandPositionRef.current) {
      onHandPositionRef.current(palmCenterX, palmCenterY, true);
    }

    const fingerTips = [8, 12, 16, 20];
    const fingerBases = [5, 9, 13, 17];
    let extendedFingers = 0;

    for (let i = 0; i < 4; i++) {
      const tip = landmarks[fingerTips[i]];
      const base = landmarks[fingerBases[i]];
      const distTip = Math.hypot(tip.x - wrist.x, tip.y - wrist.y);
      const distBase = Math.hypot(base.x - wrist.x, base.y - wrist.y);
      if (distTip > distBase * 1.5) {
        extendedFingers++;
      }
    }

    const thumbTip = landmarks[4];
    const thumbBase = landmarks[2];
    const distThumbTip = Math.hypot(thumbTip.x - wrist.x, thumbTip.y - wrist.y);
    const distThumbBase = Math.hypot(thumbBase.x - wrist.x, thumbBase.y - wrist.y);
    if (distThumbTip > distThumbBase * 1.2) extendedFingers++;

    if (extendedFingers >= 4) {
      openFrames.current++;
      closedFrames.current = 0;
      setGestureStatus("张开五指 · 星海散开");

      if (openFrames.current > CONFIDENCE_THRESHOLD) {
        if (lastModeRef.current !== TreeMode.CHAOS) {
          lastModeRef.current = TreeMode.CHAOS;
          onModeChangeRef.current(TreeMode.CHAOS);
        }
      }
    } else if (extendedFingers <= 1) {
      closedFrames.current++;
      openFrames.current = 0;
      setGestureStatus("握紧拳头 · 聚合成树");

      if (closedFrames.current > CONFIDENCE_THRESHOLD) {
        if (lastModeRef.current !== TreeMode.FORMED) {
          lastModeRef.current = TreeMode.FORMED;
          onModeChangeRef.current(TreeMode.FORMED);
        }
      }
    } else {
      setGestureStatus("已识别手势");
      openFrames.current = 0;
      closedFrames.current = 0;
    }
  }, []);

  const startPredictionLoop = useCallback(() => {
    if (animationFrameIdRef.current !== null) {
      cancelAnimationFrame(animationFrameIdRef.current);
    }

    const predictWebcam = () => {
      const video = videoRef.current;
      const landmarker = handLandmarkerRef.current;

      if (video && landmarker && video.readyState >= 2 && video.videoWidth > 0) {
        try {
          const result = landmarker.detectForVideo(video, performance.now());

          if (result.landmarks && result.landmarks.length > 0) {
            setIsHandDetected(true);
            const twoHandsDetected = result.landmarks.length >= 2;
            if (onTwoHandsDetectedRef.current) {
              onTwoHandsDetectedRef.current(twoHandsDetected);
            }
            detectGesture(result.landmarks[0]);
          } else {
            setIsHandDetected(false);
            setGestureStatus("手势已开启 · 等待手势");
            if (onHandPositionRef.current) {
              onHandPositionRef.current(0.5, 0.5, false);
            }
            if (onTwoHandsDetectedRef.current) {
              onTwoHandsDetectedRef.current(false);
            }
            openFrames.current = Math.max(0, openFrames.current - 1);
            closedFrames.current = Math.max(0, closedFrames.current - 1);
          }
        } catch (err) {
          console.warn("Hand detection frame skipped:", err);
        }
      }

      animationFrameIdRef.current = requestAnimationFrame(predictWebcam);
    };

    animationFrameIdRef.current = requestAnimationFrame(predictWebcam);
  }, [detectGesture]);

  const stopWebcam = useCallback(() => {
    requestIdRef.current += 1;
    if (animationFrameIdRef.current !== null) {
      cancelAnimationFrame(animationFrameIdRef.current);
      animationFrameIdRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
    setIsHandDetected(false);
    if (onHandPositionRef.current) {
      onHandPositionRef.current(0.5, 0.5, false);
    }
    if (onTwoHandsDetectedRef.current) {
      onTwoHandsDetectedRef.current(false);
    }
  }, []);

  const handlePauseCamera = useCallback(() => {
    stopWebcam();
    setCameraError(null);
    setGestureStatus("手势已暂停");
  }, [stopWebcam]);

  const startWebcam = useCallback(async () => {
    setCameraError(null);
    setGestureStatus("正在请求摄像头...");

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("请使用 http://localhost:3010 访问以启用摄像头");
      setGestureStatus("摄像头不可用");
      return;
    }

    stopWebcam();
    const currentRequestId = ++requestIdRef.current;

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: "user" },
        });
      } catch (constraintErr: any) {
        if (constraintErr?.name === "OverconstrainedError") {
          stream = await navigator.mediaDevices.getUserMedia({ video: true });
        } else {
          throw constraintErr;
        }
      }

      // If unmounted or superseded by a newer request (e.g. React StrictMode), release immediately
      if (!isMountedRef.current || currentRequestId !== requestIdRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        if (!isMountedRef.current || currentRequestId !== requestIdRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        setIsCameraActive(true);
        setGestureStatus(handLandmarkerRef.current ? "手势已开启 · 等待手势" : "手势模型加载中...");
        startPredictionLoop();
      }
    } catch (err: any) {
      if (!isMountedRef.current || currentRequestId !== requestIdRef.current) {
        return;
      }
      console.error("Error accessing webcam:", err);
      const name = err?.name || "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setCameraError("摄像头权限被拒绝，请在浏览器地址栏允许访问");
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        setCameraError("未检测到可用摄像头设备");
      } else if (name === "NotReadableError" || name === "TrackStartError") {
        setCameraError("摄像头被占用或隐私开关未打开");
      } else {
        setCameraError(`无法打开摄像头 (${name || "未知错误"})`);
      }
      setGestureStatus("摄像头未开启");
      setIsCameraActive(false);
    }
  }, [startPredictionLoop, stopWebcam]);

  useEffect(() => {
    isMountedRef.current = true;
    let cancelled = false;

    const setupMediaPipe = async () => {
      try {
        const vision = await FilesetResolver.forVisionTasks("/wasm");
        if (cancelled) return;

        let landmarker: HandLandmarker;
        try {
          landmarker = await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: "/models/hand_landmarker.task",
              delegate: "GPU",
            },
            runningMode: "VIDEO",
            numHands: 2,
          });
        } catch (gpuError) {
          console.warn("GPU delegate failed, falling back to CPU:", gpuError);
          landmarker = await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: "/models/hand_landmarker.task",
              delegate: "CPU",
            },
            runningMode: "VIDEO",
            numHands: 2,
          });
        }

        if (cancelled) {
          landmarker.close();
          return;
        }

        handLandmarkerRef.current = landmarker;
        setGestureStatus((prev) => (prev.includes("加载模型") ? "等待手势..." : prev));
      } catch (error) {
        console.error("Error initializing MediaPipe:", error);
        if (!cancelled) {
          setGestureStatus("手势模型加载失败");
        }
      }
    };

    // Delay webcam startup slightly so React StrictMode's instant first unmount cancels cleanly
    const webcamTimer = window.setTimeout(() => {
      if (!cancelled) {
        startWebcam();
      }
    }, 150);

    setupMediaPipe();

    return () => {
      cancelled = true;
      isMountedRef.current = false;
      window.clearTimeout(webcamTimer);
      stopWebcam();
      if (handLandmarkerRef.current) {
        handLandmarkerRef.current.close();
        handLandmarkerRef.current = null;
      }
    };
  }, [startWebcam, stopWebcam]);

  return (
    <div className="absolute bottom-10 left-10 z-50 flex items-center pointer-events-auto">
      {/* Hidden video element kept offscreen for continuous MediaPipe frame decoding */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        aria-hidden="true"
        className="fixed -left-[9999px] top-0 w-[320px] h-[240px] opacity-0 pointer-events-none"
      />

      {/* Minimal transparent gesture status pill */}
      <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-full border border-[#D4AF37]/55 bg-transparent backdrop-blur-sm">
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${
            isCameraActive
              ? isHandDetected
                ? 'bg-[#D4AF37] shadow-[0_0_8px_#D4AF37]'
                : 'bg-emerald-400 animate-pulse'
              : 'bg-white/30'
          }`}
        />
        <span className="text-xs font-serif text-[#F5E6BF] whitespace-nowrap">
          {cameraError || gestureStatus}
        </span>
        {isCameraActive ? (
          <button
            type="button"
            onClick={handlePauseCamera}
            className="ml-1 px-2 py-0.5 text-[11px] text-[#D4AF37]/90 border border-[#D4AF37]/40 rounded-full hover:bg-[#D4AF37]/20 transition-colors cursor-pointer whitespace-nowrap"
          >
            暂停
          </button>
        ) : (
          <button
            type="button"
            onClick={startWebcam}
            className="ml-1 px-2 py-0.5 text-[11px] text-[#D4AF37] border border-[#D4AF37]/60 rounded-full hover:bg-[#D4AF37] hover:text-black transition-colors cursor-pointer whitespace-nowrap"
          >
            {cameraError ? "重试" : "开启"}
          </button>
        )}
      </div>
    </div>
  );
};

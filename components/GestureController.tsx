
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
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handLandmarkerRef = useRef<HandLandmarker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationFrameIdRef = useRef<number | null>(null);
  const requestIdRef = useRef(0);
  const isMountedRef = useRef(true);

  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [gestureStatus, setGestureStatus] = useState<string>("正在启动摄像头...");
  const [handPos, setHandPos] = useState<{ x: number; y: number } | null>(null);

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

  // Draw a single hand without clearing canvas
  const drawSingleHandSkeleton = (
    landmarks: any[],
    ctx: CanvasRenderingContext2D,
    canvas: HTMLCanvasElement
  ) => {
    const connections = [
      [0, 1], [1, 2], [2, 3], [3, 4],
      [0, 5], [5, 6], [6, 7], [7, 8],
      [0, 9], [9, 10], [10, 11], [11, 12],
      [0, 13], [13, 14], [14, 15], [15, 16],
      [0, 17], [17, 18], [18, 19], [19, 20],
      [5, 9], [9, 13], [13, 17],
    ];

    ctx.lineWidth = 3;
    ctx.strokeStyle = '#D4AF37';
    connections.forEach(([start, end]) => {
      const startPoint = landmarks[start];
      const endPoint = landmarks[end];
      ctx.beginPath();
      ctx.moveTo(startPoint.x * canvas.width, startPoint.y * canvas.height);
      ctx.lineTo(endPoint.x * canvas.width, endPoint.y * canvas.height);
      ctx.stroke();
    });

    landmarks.forEach((landmark) => {
      const x = landmark.x * canvas.width;
      const y = landmark.y * canvas.height;
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, 2 * Math.PI);
      ctx.fillStyle = '#228B22';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 0.5;
      ctx.stroke();
    });
  };

  const drawAllHands = (allLandmarks: any[][]) => {
    if (!canvasRef.current || !videoRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = videoRef.current.videoWidth;
    canvas.height = videoRef.current.videoHeight;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    allLandmarks.forEach((landmarks) => {
      drawSingleHandSkeleton(landmarks, ctx, canvas);
    });
  };

  const detectGesture = useCallback((landmarks: any[]) => {
    const wrist = landmarks[0];
    const palmCenterX =
      (landmarks[0].x + landmarks[5].x + landmarks[9].x + landmarks[13].x + landmarks[17].x) / 5;
    const palmCenterY =
      (landmarks[0].y + landmarks[5].y + landmarks[9].y + landmarks[13].y + landmarks[17].y) / 5;

    setHandPos({ x: palmCenterX, y: palmCenterY });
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
      setGestureStatus("识别手势中...");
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
            const twoHandsDetected = result.landmarks.length >= 2;
            if (onTwoHandsDetectedRef.current) {
              onTwoHandsDetectedRef.current(twoHandsDetected);
            }
            drawAllHands(result.landmarks);
            detectGesture(result.landmarks[0]);
          } else {
            setGestureStatus("等待手势...");
            setHandPos(null);
            if (onHandPositionRef.current) {
              onHandPositionRef.current(0.5, 0.5, false);
            }
            if (onTwoHandsDetectedRef.current) {
              onTwoHandsDetectedRef.current(false);
            }
            if (canvasRef.current) {
              const ctx = canvasRef.current.getContext('2d');
              if (ctx) {
                ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
              }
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
  }, []);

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
        setGestureStatus(handLandmarkerRef.current ? "等待手势..." : "摄像头已开 · 加载模型中...");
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
    <div className="absolute top-6 right-[8%] z-50 flex flex-col items-end pointer-events-auto">
      {/* Camera Preview Frame */}
      <div className="relative w-[18.75vw] min-w-[200px] h-[14.0625vw] min-h-[150px] border-2 border-[#D4AF37] rounded-lg overflow-hidden shadow-[0_0_20px_rgba(212,175,55,0.3)] bg-black">
        {/* Decorative Lines */}
        <div className="absolute inset-0 border border-[#F5E6BF]/20 m-1 rounded-sm z-10 pointer-events-none"></div>

        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-cover transform -scale-x-100 transition-opacity duration-500 ${
            isCameraActive ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* Canvas for hand skeleton overlay */}
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-full h-full object-cover transform -scale-x-100 pointer-events-none z-20"
        />

        {/* Hand Position Indicator */}
        {handPos && (
          <div
            className="absolute w-2 h-2 bg-[#D4AF37] rounded-full border border-white pointer-events-none z-20"
            style={{
              left: `${(1 - handPos.x) * 100}%`,
              top: `${handPos.y * 100}%`,
              transform: 'translate(-50%, -50%)',
            }}
          />
        )}

        {/* Fallback overlay when camera is inactive or errored */}
        {!isCameraActive && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center p-3 text-center bg-black/80">
            <p className="text-[11px] leading-snug text-[#F5E6BF] mb-2">
              {cameraError || gestureStatus}
            </p>
            <button
              type="button"
              onClick={startWebcam}
              className="px-3 py-1 text-[11px] text-[#D4AF37] border border-[#D4AF37] rounded hover:bg-[#D4AF37] hover:text-black transition-colors cursor-pointer"
            >
              {cameraError ? "重试开启摄像头" : "开启摄像头"}
            </button>
          </div>
        )}

        {/* Live status badge when camera is active */}
        {isCameraActive && (
          <div className="absolute bottom-1.5 left-1.5 right-1.5 z-30 flex justify-center pointer-events-none">
            <span className="px-2 py-0.5 text-[10px] text-[#F5E6BF] bg-black/65 border border-[#D4AF37]/40 rounded backdrop-blur-sm truncate">
              {gestureStatus}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

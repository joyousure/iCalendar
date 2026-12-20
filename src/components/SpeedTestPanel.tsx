import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Loader2,
  MapPin,
  Play,
  RefreshCw,
  Square,
  Upload,
} from 'lucide-react';
import { CircleCloseButton } from './IosNavChrome';
import {
  fetchLiveNetworkInfo,
  loadCachedNetworkInfo,
  measureRealNetworkSpeed,
  type LiveNetworkInfo,
} from '../utils/liveDataSync';
import {
  loadSpeedTestLastCache,
  saveSpeedTestLastCache,
  saveSpeedTestRecordIdb,
  type SpeedTestLastCacheRecord,
} from '../utils/offlineDb';
import {
  evaluateWebRtcExitDiagnosis,
  startWebRtcExitProbe,
  type NormalizedIp,
  type PublicIpFetchStatus,
} from '../utils/webrtcProbe';
import {
  computeSpeedtestDelta,
  createInitialNodeProbeStates,
  getLatencyToneClass,
  probeSingleNodeLatency,
  SPEED_MATRIX_NODES,
  type NodeProbeState,
  type SpeedNodeId,
} from '../utils/speedtestHelpers';
import { triggerHaptic } from '../utils/haptics';

interface SpeedTestPanelProps {
  isActive: boolean;
  onClose: () => void;
  showToast: (msg: string) => void;
  toastDoneLabel?: string;
}

interface SpeedSample {
  phase: 'download' | 'upload';
  mbps: number;
}

const SPEED_STOPS = [0, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000] as const;
const SPEED_LABELS = ['0', '5', '10', '20', '50', '100', '200', '500', '1G', '2G', '5G', '10G'] as const;

function mbpsToGaugeRatio(mbps: number): number {
  const clamped = Math.max(0, Math.min(10000, Number.isFinite(mbps) ? mbps : 0));
  if (clamped <= 0) return 0;
  for (let i = 0; i < SPEED_STOPS.length - 1; i += 1) {
    const lo = SPEED_STOPS[i];
    const hi = SPEED_STOPS[i + 1];
    if (clamped <= hi) {
      const segFrac = hi > lo ? (clamped - lo) / (hi - lo) : 0;
      return (i + segFrac) / (SPEED_STOPS.length - 1);
    }
  }
  return 1;
}

function formatSpeedDisplay(mbps: number) {
  if (!mbps || mbps <= 0) {
    return { val: '0.0', unit: 'Mbps' };
  }
  if (mbps >= 1000) {
    return { val: (mbps / 1000).toFixed(2), unit: 'Gbps' };
  }
  return { val: mbps.toFixed(1), unit: 'Mbps' };
}

function buildSparklinePaths(samples: SpeedSample[], width: number, height: number) {
  if (samples.length < 2) return null;
  const maxVal = Math.max(10, ...samples.map((s) => s.mbps));
  const padY = 3;
  const usableH = Math.max(1, height - padY * 2);
  const stepX = width / Math.max(1, samples.length - 1);

  const pts = samples.map((s, idx) => {
    const x = idx * stepX;
    const norm = Math.max(0, Math.min(1, s.mbps / maxVal));
    const y = height - padY - norm * usableH;
    return { x, y };
  });

  let line = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const midX = ((prev.x + curr.x) / 2).toFixed(1);
    line += ` Q ${midX} ${prev.y.toFixed(1)} ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }

  const last = pts[pts.length - 1];
  const area = `${line} L ${last.x.toFixed(1)} ${height} L 0 ${height} Z`;
  return { line, area, lastX: last.x, lastY: last.y };
}

function NodeBrandIcon({ nodeId }: { nodeId: SpeedNodeId }) {
  switch (nodeId) {
    case 'aliyun':
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <path d="M4 6h4v2.5H6.5v7H8V18H4V6zm16 0h-4v2.5h1.5v7H16V18h4V6zM9.5 11h5v2h-5v-2z" fill="#FF6A00" />
        </svg>
      );
    case 'tencent':
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <path d="M18.2 10.6A5.6 5.6 0 0 0 7.4 9.2 4.4 4.4 0 0 0 6.6 18h11.1a3.7 3.7 0 0 0 .5-7.4Z" fill="#006EFF" />
          <path d="M9.5 13.5h5" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'bilibili':
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <path d="M7.5 4.2 10 6.8h4l2.5-2.6" stroke="#FB7299" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="3.5" y="7" width="17" height="12.5" rx="3.2" stroke="#FB7299" strokeWidth="2" />
          <path d="M8.5 11.5v2.6M15.5 11.5v2.6" stroke="#FB7299" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'cloudflare':
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <path d="M17.8 11.1a4.7 4.7 0 0 0-8.9-1.5 3.6 3.6 0 0 0-4.9 3.4 3.4 3.4 0 0 0 3.4 3.5h10.2a2.9 2.9 0 0 0 .2-5.4Z" fill="#F38020" />
        </svg>
      );
    case 'github':
      return (
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="currentColor"
          className="shrink-0 text-neutral-800 dark:text-neutral-100"
          aria-hidden="true"
        >
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2C6.475 2 2 6.475 2 12c0 4.425 2.862 8.162 6.838 9.488.5.087.687-.213.687-.475 0-.238-.012-1.025-.012-1.863-2.513.463-3.163-.612-3.363-1.175-.112-.287-.6-1.175-1.025-1.412-.35-.188-.85-.65-.012-.663.787-.012 1.35.725 1.537 1.025.9 1.513 2.338 1.088 2.913.825.087-.65.35-1.087.637-1.337-2.225-.25-4.55-1.113-4.55-4.938 0-1.087.388-1.987 1.025-2.687-.1-.25-.45-1.275.1-2.65 0 0 .837-.263 2.75 1.025A9.3 9.3 0 0 1 12 6.837c.85 0 1.7.113 2.5.338 1.913-1.3 2.75-1.025 2.75-1.025.55 1.375.2 2.4.1 2.65.637.7 1.025 1.588 1.025 2.688 0 3.837-2.338 4.687-4.563 4.937.363.313.675.913.675 1.85 0 1.338-.012 2.413-.012 2.75 0 .263.187.575.687.475A10.014 10.014 0 0 0 22 12c0-5.525-4.475-10-10-10Z"
          />
        </svg>
      );
    case 'youtube':
      return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
          <rect x="2.2" y="5.2" width="19.6" height="13.6" rx="4" fill="#FF0000" />
          <path d="M10 9.4v5.2l4.8-2.6L10 9.4Z" fill="#FFFFFF" />
        </svg>
      );
  }
}

export const SpeedTestPanel: React.FC<SpeedTestPanelProps> = ({
  isActive,
  onClose,
  showToast,
  toastDoneLabel = '网络测速',
}) => {
  const [netInfo, setNetInfo] = useState<LiveNetworkInfo>(() => loadCachedNetworkInfo());
  const netInfoRef = useRef<LiveNetworkInfo>(netInfo);
  netInfoRef.current = netInfo;

  const [publicIpStatus, setPublicIpStatus] = useState<PublicIpFetchStatus>('loading');
  const [webrtcIps, setWebrtcIps] = useState<NormalizedIp[]>([]);
  const [webrtcStatus, setWebrtcStatus] = useState<'probing' | 'done'>('probing');

  const [isSpeedTesting, setIsSpeedTesting] = useState(false);
  const [speedProgress, setSpeedProgress] = useState(0);
  const [speedPhase, setSpeedPhase] = useState<'idle' | 'ping' | 'download' | 'upload' | 'done'>('idle');
  const [liveGaugeMbps, setLiveGaugeMbps] = useState(0);
  const [consumedBytes, setConsumedBytes] = useState(0);
  const [speedSamples, setSpeedSamples] = useState<SpeedSample[]>([]);
  const [speedMetrics, setSpeedMetrics] = useState({
    download: 0,
    upload: 0,
    ping: 0,
    jitter: 0,
  });

  // Historical baseline from kv_cache (excluded from user personal backups)
  const [previousSnapshot, setPreviousSnapshot] = useState<SpeedTestLastCacheRecord | null>(null);
  const previousSnapshotRef = useRef<SpeedTestLastCacheRecord | null>(null);
  const [comparisonBaseline, setComparisonBaseline] = useState<SpeedTestLastCacheRecord | null>(null);

  // Per-node latency probe states & strict isolation refs
  const [nodeStates, setNodeStates] = useState<Record<SpeedNodeId, NodeProbeState>>(
    () => createInitialNodeProbeStates()
  );
  const nodeAbortMapRef = useRef<Map<SpeedNodeId, AbortController>>(new Map());
  const nodeSeqRef = useRef<Record<SpeedNodeId, number>>({
    aliyun: 0,
    cloudflare: 0,
    tencent: 0,
    github: 0,
    bilibili: 0,
    youtube: 0,
  });

  const runIdRef = useRef(0);
  const speedAbortCtrlRef = useRef<AbortController | null>(null);
  const netInfoAbortCtrlRef = useRef<AbortController | null>(null);
  const webrtcProbeIdRef = useRef(0);
  const webrtcCancelRef = useRef<(() => void) | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const cancelWebRtcProbe = useCallback(() => {
    webrtcProbeIdRef.current += 1;
    if (webrtcCancelRef.current) {
      webrtcCancelRef.current();
      webrtcCancelRef.current = null;
    }
  }, []);

  const triggerWebRtcProbe = useCallback(() => {
    webrtcCancelRef.current?.();
    webrtcCancelRef.current = null;
    const probeId = webrtcProbeIdRef.current + 1;
    webrtcProbeIdRef.current = probeId;
    setWebrtcStatus('probing');
    webrtcCancelRef.current = startWebRtcExitProbe({
      timeoutMs: 2500,
      onSettled: (ips) => {
        if (!isMountedRef.current || webrtcProbeIdRef.current !== probeId) return;
        webrtcCancelRef.current = null;
        setWebrtcIps(ips);
        setWebrtcStatus('done');
      },
    });
  }, []);

  const abortAllNodeProbes = useCallback(() => {
    nodeAbortMapRef.current.forEach((ctrl) => {
      try {
        ctrl.abort();
      } catch {}
    });
    nodeAbortMapRef.current.clear();
    (Object.keys(nodeSeqRef.current) as SpeedNodeId[]).forEach((id) => {
      nodeSeqRef.current[id] += 1;
    });
  }, []);

  const probeNodeIsolated = useCallback(async (nodeId: SpeedNodeId) => {
    const def = SPEED_MATRIX_NODES.find((n) => n.id === nodeId);
    if (!def) return;

    const prevCtrl = nodeAbortMapRef.current.get(nodeId);
    if (prevCtrl) {
      try {
        prevCtrl.abort();
      } catch {}
    }

    const seq = (nodeSeqRef.current[nodeId] || 0) + 1;
    nodeSeqRef.current[nodeId] = seq;

    const controller = new AbortController();
    nodeAbortMapRef.current.set(nodeId, controller);

    setNodeStates((prev) => ({
      ...prev,
      [nodeId]: { ...prev[nodeId], status: 'probing' },
    }));

    const outcome = await probeSingleNodeLatency(def, {
      controller,
      timeoutMs: 5000,
    });

    if (nodeAbortMapRef.current.get(nodeId) === controller) {
      nodeAbortMapRef.current.delete(nodeId);
    }

    if (!isMountedRef.current || nodeSeqRef.current[nodeId] !== seq || outcome.status === 'aborted') {
      return;
    }

    setNodeStates((prev) => ({
      ...prev,
      [nodeId]: {
        status: outcome.status === 'ok' ? 'ok' : 'timeout',
        latencyMs: outcome.status === 'ok' ? outcome.latencyMs : null,
      },
    }));
  }, []);

  const probeAllMatrixNodes = useCallback(() => {
    SPEED_MATRIX_NODES.forEach((node) => {
      void probeNodeIsolated(node.id);
    });
  }, [probeNodeIsolated]);

  const abortAllSpeedRequests = useCallback(() => {
    runIdRef.current += 1;
    if (speedAbortCtrlRef.current) {
      speedAbortCtrlRef.current.abort();
      speedAbortCtrlRef.current = null;
    }
    if (netInfoAbortCtrlRef.current) {
      netInfoAbortCtrlRef.current.abort();
      netInfoAbortCtrlRef.current = null;
    }
    cancelWebRtcProbe();
    abortAllNodeProbes();
    setPublicIpStatus((prev) =>
      prev === 'loading'
        ? netInfoRef.current.ip && netInfoRef.current.ip !== '--'
          ? 'success'
          : 'error'
        : prev
    );
    setIsSpeedTesting(false);
    setSpeedPhase((prev) => (prev === 'done' ? 'done' : 'idle'));
  }, [abortAllNodeProbes, cancelWebRtcProbe]);

  const refreshDualExitNetInfo = useCallback(() => {
    netInfoAbortCtrlRef.current?.abort();
    const ctrl = new AbortController();
    netInfoAbortCtrlRef.current = ctrl;
    setPublicIpStatus('loading');
    triggerWebRtcProbe();

    void fetchLiveNetworkInfo(ctrl.signal, (partial) => {
      if (!ctrl.signal.aborted && isMountedRef.current) {
        setNetInfo(partial);
      }
    })
      .then((finalInfo) => {
        if (ctrl.signal.aborted || !isMountedRef.current) return;
        setNetInfo(finalInfo);
        const hasValidIp = Boolean(finalInfo.isLive && finalInfo.ip && finalInfo.ip !== '--');
        setPublicIpStatus(hasValidIp ? 'success' : 'error');
      })
      .catch(() => {
        if (!ctrl.signal.aborted && isMountedRef.current) {
          setPublicIpStatus('error');
        }
      });
  }, [triggerWebRtcProbe]);

  const handleRefreshDiagnostics = useCallback(() => {
    triggerHaptic('selection');
    refreshDualExitNetInfo();
    probeAllMatrixNodes();
  }, [refreshDualExitNetInfo, probeAllMatrixNodes]);

  // Load previous kv_cache snapshot & initiate zero-traffic passive diagnostics on enter
  useEffect(() => {
    if (!isActive) {
      abortAllSpeedRequests();
      return;
    }

    let cancelled = false;
    void loadSpeedTestLastCache().then((cached) => {
      if (cancelled || !isMountedRef.current) return;
      previousSnapshotRef.current = cached;
      setPreviousSnapshot(cached);
    });

    refreshDualExitNetInfo();
    probeAllMatrixNodes();

    const onGlobalSync = () => {
      if (!isMountedRef.current) return;
      setNetInfo(loadCachedNetworkInfo());
    };
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        abortAllSpeedRequests();
      }
    };
    window.addEventListener('app-live-sync', onGlobalSync);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      window.removeEventListener('app-live-sync', onGlobalSync);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      abortAllSpeedRequests();
    };
  }, [isActive, refreshDualExitNetInfo, probeAllMatrixNodes, abortAllSpeedRequests]);

  const runSpeedTest = async () => {
    if (isSpeedTesting) return;
    triggerHaptic('selection');

    speedAbortCtrlRef.current?.abort();
    const ctrl = new AbortController();
    speedAbortCtrlRef.current = ctrl;
    const runId = runIdRef.current + 1;
    runIdRef.current = runId;

    const baselineBeforeRun = previousSnapshotRef.current || previousSnapshot;
    setComparisonBaseline(baselineBeforeRun);

    setConsumedBytes(0);
    setSpeedSamples([]);
    setIsSpeedTesting(true);
    setSpeedProgress(10);
    setSpeedPhase('ping');
    setLiveGaugeMbps(0);
    setSpeedMetrics({
      download: 0,
      upload: 0,
      ping: 0,
      jitter: 0,
    });

    setPublicIpStatus('loading');
    triggerWebRtcProbe();
    probeAllMatrixNodes();

    let latestNetInfo = netInfoRef.current;
    void fetchLiveNetworkInfo(ctrl.signal, (partial) => {
      if (!ctrl.signal.aborted && isMountedRef.current && runIdRef.current === runId) {
        latestNetInfo = partial;
        setNetInfo(partial);
      }
    })
      .then((finalInfo) => {
        if (ctrl.signal.aborted || !isMountedRef.current || runIdRef.current !== runId) return;
        latestNetInfo = finalInfo;
        setNetInfo(finalInfo);
        const hasValidIp = Boolean(finalInfo.isLive && finalInfo.ip && finalInfo.ip !== '--');
        setPublicIpStatus(hasValidIp ? 'success' : 'error');
      })
      .catch(() => {
        if (!ctrl.signal.aborted && isMountedRef.current && runIdRef.current === runId) {
          setPublicIpStatus('error');
        }
      });

    try {
      const result = await measureRealNetworkSpeed(
        (phase, valueMbps, pingMs, jitterMs, bytesSoFar) => {
          if (ctrl.signal.aborted || !isMountedRef.current || runIdRef.current !== runId) return;
          setSpeedPhase(phase);
          if (typeof bytesSoFar === 'number' && Number.isFinite(bytesSoFar)) {
            setConsumedBytes(bytesSoFar);
          }
          if (phase === 'ping') {
            setSpeedProgress(25);
            setSpeedMetrics((prev) => ({ ...prev, ping: pingMs, jitter: jitterMs }));
          } else if (phase === 'download') {
            setSpeedProgress(68);
            setLiveGaugeMbps(valueMbps);
            if (valueMbps > 0) {
              setSpeedSamples((prev) => [...prev.slice(-31), { phase: 'download', mbps: valueMbps }]);
            }
            setSpeedMetrics((prev) => ({
              ...prev,
              download: valueMbps,
              ping: pingMs,
              jitter: jitterMs,
            }));
          } else if (phase === 'upload') {
            if (valueMbps > 0) {
              setSpeedProgress(95);
              setLiveGaugeMbps(valueMbps);
              setSpeedSamples((prev) => [...prev.slice(-31), { phase: 'upload', mbps: valueMbps }]);
              setSpeedMetrics((prev) => ({ ...prev, upload: valueMbps }));
            } else {
              setSpeedProgress(76);
            }
          }
        },
        {
          signal: ctrl.signal,
          nodeMode: 'auto',
        }
      );

      if (ctrl.signal.aborted || !isMountedRef.current || runIdRef.current !== runId) return;

      setConsumedBytes(result.consumedBytes);
      setSpeedMetrics({
        download: result.downloadMbps,
        upload: result.uploadMbps,
        ping: result.pingMs,
        jitter: result.jitterMs,
      });
      setLiveGaugeMbps(result.downloadMbps);
      setSpeedProgress(100);
      setSpeedPhase('done');

      void saveSpeedTestRecordIdb({
        id: `st_${Date.now()}`,
        timestamp: Date.now(),
        nodeMode: 'auto',
        downloadMbps: result.downloadMbps,
        uploadMbps: result.uploadMbps,
        pingMs: result.pingMs,
        jitterMs: result.jitterMs,
        routeDiagnosis: latestNetInfo.routeDiagnosis || '直连网络',
        globalIp: latestNetInfo.globalIp,
        domesticIp: latestNetInfo.domesticIp,
      });

      if (result.downloadMbps > 0 && result.pingMs > 0) {
        const nextCached: SpeedTestLastCacheRecord = {
          key: 'speedtest_last_valid_v1',
          downloadMbps: result.downloadMbps,
          uploadMbps: result.uploadMbps,
          pingMs: result.pingMs,
          jitterMs: result.jitterMs,
          updatedAt: Date.now(),
        };
        previousSnapshotRef.current = nextCached;
        setPreviousSnapshot(nextCached);
        void saveSpeedTestLastCache({
          downloadMbps: result.downloadMbps,
          uploadMbps: result.uploadMbps,
          pingMs: result.pingMs,
          jitterMs: result.jitterMs,
        });
      }

      showToast(toastDoneLabel);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
    } finally {
      if (speedAbortCtrlRef.current === ctrl) {
        speedAbortCtrlRef.current = null;
      }
      if (isMountedRef.current && runIdRef.current === runId) {
        setIsSpeedTesting(false);
      }
    }
  };

  const webrtcDiagnosis = useMemo(
    () =>
      evaluateWebRtcExitDiagnosis({
        webrtcStatus,
        webrtcIps,
        publicIp: netInfo.ip,
        publicIpStatus,
      }),
    [webrtcStatus, webrtcIps, netInfo.ip, publicIpStatus]
  );

  const deltaSummary = useMemo(() => {
    if (speedPhase !== 'done') return null;
    if (!comparisonBaseline || comparisonBaseline.downloadMbps <= 0.05) return null;
    return computeSpeedtestDelta({
      currentDownloadMbps: speedMetrics.download,
      currentPingMs: speedMetrics.ping,
      previous: comparisonBaseline,
    });
  }, [speedPhase, speedMetrics.download, speedMetrics.ping, comparisonBaseline]);

  // Precision Instrument Gauge Geometry
  const cx = 180;
  const cy = 152;
  const rOuterBezel = 136;
  const rArc = 123;
  const rInnerRing = 82;
  const startDeg = 154;
  const sweepDeg = 232;
  const circumference = 2 * Math.PI * rArc;
  const arcLength = circumference * (sweepDeg / 360);
  const outerBezelCirc = 2 * Math.PI * rOuterBezel;
  const outerBezelLen = outerBezelCirc * (sweepDeg / 360);
  const innerRingCirc = 2 * Math.PI * rInnerRing;
  const innerRingLen = innerRingCirc * (sweepDeg / 360);

  const rawActiveMbps = isSpeedTesting ? liveGaugeMbps : speedMetrics.download;
  const activeMbps = Math.max(0, Math.min(10000, Number.isFinite(rawActiveMbps) ? rawActiveMbps : 0));
  const gaugeRatio = isSpeedTesting
    ? speedPhase === 'ping'
      ? Math.max(0.015, speedProgress / 600)
      : activeMbps > 0
      ? Math.max(0.015, mbpsToGaugeRatio(activeMbps))
      : 0.015
    : activeMbps > 0
    ? Math.max(0.015, mbpsToGaugeRatio(activeMbps))
    : 0;

  const dashOffset = arcLength * (1 - gaugeRatio);
  const totalTicks = (SPEED_STOPS.length - 1) * 4;
  const activeDeg = startDeg + gaugeRatio * sweepDeg;

  const isUploadGaugeActive = speedPhase === 'upload' && speedMetrics.upload > 0;
  const isPingGaugeActive = speedPhase === 'ping';
  const phaseColor = isUploadGaugeActive
    ? '#30D158'
    : isPingGaugeActive
    ? '#FF9F0A'
    : '#007AFF';
  const activeArcGrad = isUploadGaugeActive
    ? 'url(#higSpeedUpGrad)'
    : isPingGaugeActive
    ? 'url(#higSpeedPingGrad)'
    : 'url(#higSpeedDownGrad)';

  const centerDisplay = formatSpeedDisplay(activeMbps);
  const dlDisplay = formatSpeedDisplay(speedMetrics.download);
  const ulDisplay = formatSpeedDisplay(speedMetrics.upload);
  const effectivePing =
    isSpeedTesting || speedPhase === 'done'
      ? speedMetrics.ping > 0
        ? speedMetrics.ping
        : netInfo.latencyMs || 0
      : 0;
  const consumedMb = consumedBytes / (1024 * 1024);

  const sparkline = useMemo(() => buildSparklinePaths(speedSamples, 220, 24), [speedSamples]);
  const sparkStroke = isUploadGaugeActive ? '#30D158' : '#007AFF';

  const stageLabel = isSpeedTesting
    ? speedPhase === 'ping'
      ? '探测延迟与抖动'
      : speedPhase === 'upload'
      ? '上行测速中'
      : '下行测速中'
    : speedPhase === 'done'
    ? '测速完成 · 下行'
    : '准备就绪';

  const downloadTag =
    speedMetrics.download >= 100
      ? '4K 流畅'
      : speedMetrics.download >= 30
      ? '高清流畅'
      : speedMetrics.download > 0
      ? '日常可用'
      : '待测';
  const uploadTag =
    speedMetrics.upload >= 50
      ? '高速传输'
      : speedMetrics.upload >= 10
      ? '稳定上行'
      : speedMetrics.upload > 0
      ? '基础传档'
      : '待测';

  const pingStatus = (() => {
    if (!effectivePing || effectivePing <= 0) {
      return {
        label: '待测',
        textClass: 'text-neutral-400 dark:text-neutral-500',
        valueClass: 'text-neutral-950 dark:text-white',
        iconClass: 'text-neutral-400 dark:text-neutral-500',
        ringClass: 'border-black/[0.06] dark:border-white/[0.09]',
      };
    }
    if (effectivePing < 100) {
      return {
        label: effectivePing <= 45 ? '极佳' : '良好',
        textClass: 'text-emerald-600 dark:text-[#30D158]',
        valueClass: 'text-emerald-700 dark:text-[#32D74B]',
        iconClass: 'text-emerald-600 dark:text-[#30D158]',
        ringClass: 'border-emerald-500/25 dark:border-[#30D158]/25',
      };
    }
    if (effectivePing <= 300) {
      return {
        label: '常规',
        textClass: 'text-sky-600 dark:text-[#64D2FF]',
        valueClass: 'text-sky-700 dark:text-[#64D2FF]',
        iconClass: 'text-sky-600 dark:text-[#64D2FF]',
        ringClass: 'border-sky-500/25 dark:border-[#0A84FF]/25',
      };
    }
    if (effectivePing <= 800) {
      return {
        label: '偏高',
        textClass: 'text-orange-600 dark:text-[#FF9F0A]',
        valueClass: 'text-orange-600 dark:text-[#FF9F0A]',
        iconClass: 'text-orange-600 dark:text-[#FF9F0A]',
        ringClass: 'border-orange-500/30 dark:border-[#FF9F0A]/30',
      };
    }
    return {
      label: '过高',
      textClass: 'text-rose-600 dark:text-[#FF453A]',
      valueClass: 'text-rose-600 dark:text-[#FF453A]',
      iconClass: 'text-rose-600 dark:text-[#FF453A]',
      ringClass: 'border-rose-500/30 dark:border-[#FF453A]/30',
    };
  })();

  const isGlobalProxy = netInfo.routeDiagnosis === '全局代理';
  const domesticColumnTitle = isGlobalProxy ? '国内（代理中）' : '国内节点';
  const isAnyProbing =
    publicIpStatus === 'loading' ||
    webrtcStatus === 'probing' ||
    SPEED_MATRIX_NODES.some((n) => nodeStates[n.id].status === 'probing');

  const [isIpMasked, setIsIpMasked] = useState(false);
  const [ipCopied, setIpCopied] = useState(false);

  const publicIpDisplay =
    netInfo.domesticIp && netInfo.globalIp && netInfo.domesticIp !== netInfo.globalIp
      ? `${netInfo.domesticIp} / ${netInfo.globalIp}`
      : netInfo.ip;

  const maskSingleIp = (ipStr: string) => {
    const trimmed = ipStr.trim();
    if (!trimmed || trimmed === '--') return trimmed;
    if (trimmed.includes('.')) {
      const parts = trimmed.split('.');
      if (parts.length === 4) return `${parts[0]}.***.***.${parts[3]}`;
    }
    if (trimmed.includes(':')) {
      const parts = trimmed.split(':');
      if (parts.length >= 3) return `${parts[0]}:***:***:${parts[parts.length - 1]}`;
    }
    return '***.***.***.***';
  };

  const renderedPublicIp = useMemo(() => {
    if (!isIpMasked || !publicIpDisplay || publicIpDisplay === '--') return publicIpDisplay;
    return publicIpDisplay
      .split('/')
      .map((seg) => maskSingleIp(seg))
      .join(' / ');
  }, [isIpMasked, publicIpDisplay]);

  const handleCopyPublicIp = useCallback(async () => {
    if (!publicIpDisplay || publicIpDisplay === '--') return;
    try {
      await navigator.clipboard.writeText(publicIpDisplay);
      setIpCopied(true);
      showToast(`已复制公网 IP: ${publicIpDisplay}`);
      window.setTimeout(() => setIpCopied(false), 1800);
    } catch {
      showToast('复制失败，请手动长按复制');
    }
  }, [publicIpDisplay, showToast]);

  const routeTextClass =
    netInfo.routeDiagnosis === '智能分流'
      ? 'text-emerald-600 dark:text-[#30D158]'
      : netInfo.routeDiagnosis === '全局代理'
      ? 'text-[#007AFF] dark:text-[#0A84FF]'
      : 'text-neutral-500 dark:text-neutral-400';

  const webrtcTextClass =
    webrtcDiagnosis.badgeVariant === 'amber'
      ? 'text-amber-600 dark:text-[#FF9F0A]'
      : webrtcDiagnosis.badgeVariant === 'emerald' || webrtcDiagnosis.badgeVariant === 'green'
      ? 'text-emerald-600 dark:text-[#30D158]'
      : 'text-neutral-500 dark:text-neutral-400';

  const surfaceClass =
    'bg-white/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-[#111113] border border-black/[0.06] dark:border-white/[0.08] shadow-[0_1px_2px_rgba(0,0,0,0.03),0_10px_28px_rgba(0,0,0,0.025)] dark:shadow-none';

  return (
    <div className="h-full w-full flex flex-col overflow-hidden bg-[#F2F2F7] dark:bg-black [.amoled-mode_&]:bg-black pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:px-6 pt-[max(0.45rem,var(--safe-top,env(safe-area-inset-top)))] sm:pt-3.5 [@media(orientation:landscape)_and_(max-height:540px)]:pt-[max(0.3rem,var(--safe-top,env(safe-area-inset-top)))] pb-[max(0.6rem,env(safe-area-inset-bottom))] sm:pb-4 [@media(orientation:landscape)_and_(max-height:540px)]:pb-[max(0.35rem,env(safe-area-inset-bottom))]">
      {/* 1. Apple Minimal Single-Line Header */}
      <header className="shrink-0 min-h-[40px] sm:min-h-[46px] [@media(orientation:landscape)_and_(max-height:540px)]:min-h-[34px] flex items-center justify-between gap-3 mb-2 sm:mb-3 [@media(orientation:landscape)_and_(max-height:540px)]:mb-1.5">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h2 className="text-[18px] sm:text-[22px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[16px] font-bold tracking-[-0.025em] text-neutral-950 dark:text-white whitespace-nowrap shrink-0">
            网络测速
          </h2>
          <div className="inline-flex items-center gap-1.5 text-[12px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[11px] font-medium text-neutral-500 dark:text-neutral-400 tabular-nums truncate">
            {isSpeedTesting && (
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0 bg-[#30D158] animate-pulse"
                aria-hidden="true"
              />
            )}
            <span className="truncate">
              {isSpeedTesting
                ? `测速中 · 已消耗 ${consumedMb.toFixed(1)} MB`
                : '实时带宽与链路诊断'}
            </span>
          </div>
        </div>

        <CircleCloseButton
          dataBack
          ariaLabel="关闭"
          onClick={() => {
            abortAllSpeedRequests();
            onClose();
          }}
        />
      </header>

      {/* 2. Single-Viewport Adaptive Stage (Portrait: Stack · Landscape/Desktop: 2-Col Split + Full-Width 4-KPI Strip) */}
      <main className="flex-1 min-h-0 flex flex-col gap-2 sm:gap-3 [@media(orientation:landscape)_and_(min-width:560px)]:grid [@media(orientation:landscape)_and_(min-width:560px)]:grid-cols-12 [@media(orientation:landscape)_and_(min-width:560px)]:grid-rows-[minmax(0,1fr)_auto] md:grid md:grid-cols-12 md:grid-rows-[minmax(0,1fr)_auto] [@media(orientation:landscape)_and_(max-height:540px)]:gap-2">
        {/* Zone A: Hero Precision Gauge Instrument */}
        <section
          aria-label="速率仪表盘"
          className={`order-1 flex-1 min-h-0 col-span-6 lg:col-span-7 row-start-1 relative overflow-hidden rounded-[24px] sm:rounded-[30px] [@media(orientation:landscape)_and_(max-height:540px)]:rounded-[22px] ${surfaceClass} flex flex-col items-center justify-between px-3.5 sm:px-6 pt-2 sm:pt-4 pb-2.5 sm:pb-5 [@media(orientation:landscape)_and_(max-height:540px)]:px-3 [@media(orientation:landscape)_and_(max-height:540px)]:py-2 select-none`}
        >
          {/* Ambient radial aura matching active phase */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 transition-opacity duration-300"
            style={{
              background: `radial-gradient(62% 58% at 50% 42%, ${phaseColor}${
                isSpeedTesting ? '18' : speedPhase === 'done' ? '12' : '08'
              } 0%, transparent 72%)`,
            }}
          />

          {/* Subtle top phase meta line (unboxed typography) */}
          <div className="relative z-10 w-full flex items-center justify-between gap-2 text-[11px] sm:text-[12px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[10.5px] font-medium text-neutral-500 dark:text-neutral-400 shrink-0">
            <span className="truncate">{stageLabel}</span>
            <span className="font-mono tabular-nums text-neutral-400 dark:text-neutral-500 shrink-0 whitespace-nowrap">
              {isSpeedTesting
                ? `${speedProgress}%`
                : speedPhase === 'done' && activeMbps > 0
                ? `${(activeMbps / 8).toFixed(1)} MB/s`
                : '0 – 10 Gbps'}
            </span>
          </div>

          {/* Centered SVG Dial (never shifts height between states) */}
          <div className="relative z-10 flex-1 min-h-0 w-full flex items-center justify-center my-0.5 overflow-hidden">
            <div className="relative h-full w-auto max-w-full max-h-[240px] sm:max-h-[360px] [@media(orientation:landscape)_and_(max-height:540px)]:max-h-[168px] aspect-[360/220] flex items-center justify-center">
              <svg
                className="pointer-events-none w-full h-full overflow-visible"
                viewBox="0 0 360 220"
                role="img"
                aria-label={`当前速率 ${centerDisplay.val} ${centerDisplay.unit}`}
              >
                <defs>
                  <linearGradient id="higSpeedDownGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#32ADE6" />
                    <stop offset="52%" stopColor="#007AFF" />
                    <stop offset="100%" stopColor="#5856D6" />
                  </linearGradient>
                  <linearGradient id="higSpeedUpGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#30D158" />
                    <stop offset="58%" stopColor="#00C7BE" />
                    <stop offset="100%" stopColor="#32ADE6" />
                  </linearGradient>
                  <linearGradient id="higSpeedPingGrad" x1="0%" y1="100%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#FFD60A" />
                    <stop offset="100%" stopColor="#FF9F0A" />
                  </linearGradient>
                  <linearGradient id="higNeedleBladeGrad" x1="0%" y1="50%" x2="100%" y2="50%">
                    <stop offset="0%" stopColor={phaseColor} stopOpacity="0.22" />
                    <stop offset="38%" stopColor={phaseColor} stopOpacity="0.88" />
                    <stop offset="100%" stopColor={phaseColor} stopOpacity="1" />
                  </linearGradient>
                  <filter id="higArcGlow" x="-24%" y="-24%" width="148%" height="148%">
                    <feGaussianBlur stdDeviation="5" />
                  </filter>
                  <filter id="higNeedleShadow" x="-30%" y="-30%" width="160%" height="160%">
                    <feDropShadow dx="0" dy="1.4" stdDeviation="1.8" floodColor="#000000" floodOpacity="0.22" />
                  </filter>
                </defs>

                {/* Machined outer hairline calibration bezel */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={rOuterBezel}
                  transform={`rotate(${startDeg} ${cx} ${cy})`}
                  fill="transparent"
                  className="stroke-black/[0.06] dark:stroke-white/[0.09]"
                  strokeWidth="0.9"
                  strokeDasharray={`${outerBezelLen} ${outerBezelCirc}`}
                  strokeLinecap="round"
                />

                {/* Recessed arc track */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={rArc}
                  transform={`rotate(${startDeg} ${cx} ${cy})`}
                  fill="transparent"
                  className="stroke-neutral-200/85 dark:stroke-white/[0.08]"
                  strokeWidth="11"
                  strokeDasharray={`${arcLength} ${circumference}`}
                  strokeLinecap="round"
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={rArc}
                  transform={`rotate(${startDeg} ${cx} ${cy})`}
                  fill="transparent"
                  className="stroke-black/[0.03] dark:stroke-black/40"
                  strokeWidth="5"
                  strokeDasharray={`${arcLength} ${circumference}`}
                  strokeLinecap="round"
                />

                {/* Soft luminous bloom under active arc */}
                {gaugeRatio > 0 && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={rArc}
                    transform={`rotate(${startDeg} ${cx} ${cy})`}
                    fill="transparent"
                    stroke={activeArcGrad}
                    strokeWidth="16"
                    strokeOpacity="0.26"
                    strokeDasharray={`${arcLength} ${circumference}`}
                    strokeDashoffset={dashOffset}
                    strokeLinecap="round"
                    filter="url(#higArcGlow)"
                    className="transition-[stroke-dashoffset] duration-150"
                  />
                )}

                {/* Active progress arc */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={rArc}
                  transform={`rotate(${startDeg} ${cx} ${cy})`}
                  fill="transparent"
                  stroke={activeArcGrad}
                  strokeWidth="10.5"
                  strokeDasharray={`${arcLength} ${circumference}`}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="round"
                  className="transition-[stroke-dashoffset] duration-150"
                />

                {/* Specular Liquid Glass highlight along active arc */}
                {gaugeRatio > 0 && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={rArc}
                    transform={`rotate(${startDeg} ${cx} ${cy})`}
                    fill="transparent"
                    stroke="#FFFFFF"
                    strokeWidth="1.6"
                    strokeOpacity="0.38"
                    strokeDasharray={`${arcLength} ${circumference}`}
                    strokeDashoffset={dashOffset}
                    strokeLinecap="round"
                    className="transition-[stroke-dashoffset] duration-150"
                  />
                )}

                {/* Inner precision graduation ticks */}
                {Array.from({ length: totalTicks + 1 }).map((_, idx) => {
                  const deg = startDeg + (idx / totalTicks) * sweepDeg;
                  const rad = (deg * Math.PI) / 180;
                  const isMajor = idx % 4 === 0;
                  const rInner = isMajor ? 106.5 : 110.5;
                  const rOuter = 114.5;
                  const activeTick = gaugeRatio > 0 && idx / totalTicks <= gaugeRatio + 0.001;
                  return (
                    <line
                      key={idx}
                      x1={cx + rInner * Math.cos(rad)}
                      y1={cy + rInner * Math.sin(rad)}
                      x2={cx + rOuter * Math.cos(rad)}
                      y2={cy + rOuter * Math.sin(rad)}
                      strokeWidth={isMajor ? 1.65 : 0.9}
                      strokeLinecap="round"
                      className={
                        activeTick
                          ? isUploadGaugeActive
                            ? 'stroke-[#30D158] transition-colors duration-150'
                            : isPingGaugeActive
                            ? 'stroke-[#FF9F0A] transition-colors duration-150'
                            : 'stroke-[#007AFF] dark:stroke-[#0A84FF] transition-colors duration-150'
                          : isMajor
                          ? 'stroke-neutral-400/75 dark:stroke-neutral-500/80'
                          : 'stroke-neutral-300/75 dark:stroke-neutral-700/80'
                      }
                    />
                  );
                })}

                {/* Logarithmic scale numerals */}
                {SPEED_LABELS.map((label, i) => {
                  const deg = startDeg + (i / (SPEED_LABELS.length - 1)) * sweepDeg;
                  const rad = (deg * Math.PI) / 180;
                  const rLabel = 94.5;
                  const isReached =
                    gaugeRatio > 0 && i / (SPEED_LABELS.length - 1) <= gaugeRatio + 0.001;
                  return (
                    <text
                      key={label}
                      x={cx + rLabel * Math.cos(rad)}
                      y={cy + rLabel * Math.sin(rad)}
                      fontSize="10"
                      textAnchor="middle"
                      dominantBaseline="central"
                      className={`tabular-nums tracking-tight transition-colors duration-150 ${
                        isReached
                          ? isUploadGaugeActive
                            ? 'fill-emerald-600 dark:fill-[#30D158] font-semibold'
                            : isPingGaugeActive
                            ? 'fill-amber-600 dark:fill-[#FF9F0A] font-semibold'
                            : 'fill-[#007AFF] dark:fill-[#64D2FF] font-semibold'
                          : 'fill-neutral-400 dark:fill-neutral-500 font-medium'
                      }`}
                    >
                      {label}
                    </text>
                  );
                })}

                {/* Inner needle field ring */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={rInnerRing}
                  transform={`rotate(${startDeg} ${cx} ${cy})`}
                  fill="transparent"
                  className="stroke-black/[0.045] dark:stroke-white/[0.07]"
                  strokeWidth="0.8"
                  strokeDasharray={`${innerRingLen} ${innerRingCirc}`}
                  strokeLinecap="round"
                />

                {/* Smooth tapered instrument needle */}
                <g
                  filter="url(#higNeedleShadow)"
                  style={{
                    transformBox: 'view-box',
                    transformOrigin: `${cx}px ${cy}px`,
                    transform: `rotate(${activeDeg}deg)`,
                  }}
                  className="transition-transform duration-[160ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                >
                  <path
                    d={`M ${cx - 11} ${cy - 2.6} L ${cx + 78} ${cy - 0.55} Q ${cx + 80} ${cy} ${cx + 78} ${cy + 0.55} L ${cx - 11} ${cy + 2.6} Z`}
                    fill="url(#higNeedleBladeGrad)"
                  />
                  <line
                    x1={cx + 5}
                    y1={cy}
                    x2={cx + 74}
                    y2={cy}
                    stroke="#FFFFFF"
                    strokeWidth="0.85"
                    strokeOpacity="0.52"
                    strokeLinecap="round"
                  />
                </g>

                {/* Machined metallic hub cap */}
                <circle
                  cx={cx}
                  cy={cy}
                  r="10.5"
                  className="fill-neutral-100 dark:fill-[#2C2C2E] stroke-black/[0.09] dark:stroke-white/[0.16]"
                  strokeWidth="0.9"
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r="6.2"
                  className="fill-white dark:fill-[#1C1C1E]"
                  stroke={phaseColor}
                  strokeWidth="2"
                />
                <circle cx={cx} cy={cy} r="2.2" fill={phaseColor} />
              </svg>

              {/* Anchored lower-bay digital speed readout (zero layout shift) */}
              <div className="pointer-events-none absolute inset-x-0 bottom-[2%] sm:bottom-[3%] [@media(orientation:landscape)_and_(max-height:540px)]:bottom-[0%] flex flex-col items-center text-center">
                <div className="flex items-baseline justify-center gap-1 tabular-nums">
                  <span
                    className={`text-[24px] min-[390px]:text-[32px] sm:text-[42px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[24px] font-semibold tracking-[-0.035em] leading-none transition-colors ${
                      isSpeedTesting || speedPhase === 'done' || activeMbps > 0
                        ? 'text-neutral-950 dark:text-white'
                        : 'text-neutral-300 dark:text-neutral-600'
                    }`}
                  >
                    {isSpeedTesting || speedPhase === 'done' || activeMbps > 0
                      ? centerDisplay.val
                      : '—'}
                  </span>
                  <span className="text-[12px] sm:text-[13px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[10.5px] font-medium text-neutral-500 dark:text-neutral-400">
                    {centerDisplay.unit}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom instrument footer: Real live sparkline + primary action CTA + historical delta */}
          <div className="relative z-20 w-full flex flex-col items-center gap-1 sm:gap-2.5 [@media(orientation:landscape)_and_(max-height:540px)]:gap-1 shrink-0">
            {/* Real throughput curve (shown seamlessly with subtle empty guide when idle) */}
            <div className="w-full max-w-[220px] sm:max-w-[280px] h-[16px] sm:h-[26px] [@media(orientation:landscape)_and_(max-height:540px)]:h-[14px] flex items-center justify-center">
              {sparkline ? (
                <svg
                  className="w-full h-full overflow-visible"
                  viewBox="0 0 220 24"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id="higSparkAreaGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                      <stop offset="0%" stopColor={sparkStroke} stopOpacity="0.24" />
                      <stop offset="100%" stopColor={sparkStroke} stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path d={sparkline.area} fill="url(#higSparkAreaGrad)" />
                  <path
                    d={sparkline.line}
                    fill="none"
                    stroke={sparkStroke}
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle cx={sparkline.lastX} cy={sparkline.lastY} r="2.6" fill={sparkStroke} />
                </svg>
              ) : (
                <div className="w-full h-[1px] bg-black/[0.06] dark:bg-white/[0.08] rounded-full" />
              )}
            </div>

            <div className="w-full flex flex-col items-center gap-1">
              {isSpeedTesting ? (
                <button
                  type="button"
                  onClick={abortAllSpeedRequests}
                  className="cursor-pointer active:scale-[0.97] transition-all duration-150 min-h-[42px] sm:min-h-[44px] [@media(orientation:landscape)_and_(max-height:540px)]:min-h-[34px] px-7 py-2 [@media(orientation:landscape)_and_(max-height:540px)]:px-5 [@media(orientation:landscape)_and_(max-height:540px)]:py-1.5 rounded-full bg-[#FF3B30] hover:bg-[#E83228] dark:bg-[#FF453A] dark:hover:bg-[#FF5B51] text-white text-[13.5px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[12px] font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-[0_6px_18px_rgba(255,59,48,0.28)]"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>停止测速</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    void runSpeedTest();
                  }}
                  className="cursor-pointer active:scale-[0.97] transition-all duration-150 min-h-[42px] sm:min-h-[44px] [@media(orientation:landscape)_and_(max-height:540px)]:min-h-[34px] px-7 py-2 [@media(orientation:landscape)_and_(max-height:540px)]:px-5 [@media(orientation:landscape)_and_(max-height:540px)]:py-1.5 rounded-full bg-[#007AFF] hover:bg-[#006CE6] dark:bg-[#0A84FF] dark:hover:bg-[#2393FF] text-white text-[13.5px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[12px] font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-[0_6px_20px_rgba(0,122,255,0.28)]"
                >
                  {speedPhase === 'done' ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5" strokeWidth={2.2} />
                      <span>重新测速</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>开始测速</span>
                    </>
                  )}
                </button>
              )}

              {deltaSummary && (
                <p className="text-[11px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[10px] font-medium text-neutral-500 dark:text-neutral-400 tabular-nums truncate max-w-full px-2">
                  {deltaSummary.formattedLine}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Zone B: Unified 4-KPI Strip (Portrait: 2×2 below gauge · Landscape/Desktop: Full-width 4-across bottom row) */}
        <section
          aria-label="核心测速指标"
          className="order-2 shrink-0 col-span-12 row-start-2 grid grid-cols-2 md:grid-cols-4 [@media(orientation:landscape)_and_(min-width:560px)]:grid-cols-4 gap-1.5 sm:gap-3 [@media(orientation:landscape)_and_(max-height:540px)]:gap-1.5"
        >
          {/* 下载速率 */}
          <div
            className={`px-3 py-2 sm:px-4 sm:py-3 [@media(orientation:landscape)_and_(max-height:540px)]:px-2.5 [@media(orientation:landscape)_and_(max-height:540px)]:py-1.5 rounded-[18px] sm:rounded-[20px] [@media(orientation:landscape)_and_(max-height:540px)]:rounded-[16px] ${surfaceClass} flex flex-col justify-between transition-colors ${
              isSpeedTesting && speedPhase === 'download'
                ? 'border-[#007AFF]/70 dark:border-[#0A84FF]/70 ring-1 ring-[#007AFF]/20'
                : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-[11px] sm:text-[12px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[10.5px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                <Download className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#0A84FF] shrink-0" strokeWidth={2} />
                下载速率
              </span>
              <span className="font-medium text-neutral-400 dark:text-neutral-500 truncate">
                {downloadTag}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-1 [@media(orientation:landscape)_and_(max-height:540px)]:mt-0.5">
              <div className="text-[20px] sm:text-[24px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[17px] font-semibold tabular-nums tracking-[-0.025em] text-neutral-950 dark:text-white leading-tight whitespace-nowrap">
                {dlDisplay.val}{' '}
                <span className="text-[11px] sm:text-[12px] font-medium text-neutral-400 dark:text-neutral-500">
                  {dlDisplay.unit}
                </span>
              </div>
              <span className="hidden sm:inline [@media(orientation:landscape)_and_(max-height:540px)]:inline text-[10.5px] font-mono tabular-nums text-neutral-400 dark:text-neutral-500 whitespace-nowrap">
                {(speedMetrics.download / 8).toFixed(1)} MB/s
              </span>
            </div>
          </div>

          {/* 上传速率 */}
          <div
            className={`px-3 py-2 sm:px-4 sm:py-3 [@media(orientation:landscape)_and_(max-height:540px)]:px-2.5 [@media(orientation:landscape)_and_(max-height:540px)]:py-1.5 rounded-[18px] sm:rounded-[20px] [@media(orientation:landscape)_and_(max-height:540px)]:rounded-[16px] ${surfaceClass} flex flex-col justify-between transition-colors ${
              isSpeedTesting && speedPhase === 'upload'
                ? 'border-[#30D158]/70 ring-1 ring-[#30D158]/20'
                : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-[11px] sm:text-[12px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[10.5px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                <Upload className="w-3.5 h-3.5 text-emerald-600 dark:text-[#30D158] shrink-0" strokeWidth={2} />
                上传速率
              </span>
              <span className="font-medium text-neutral-400 dark:text-neutral-500 truncate">
                {uploadTag}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-1 [@media(orientation:landscape)_and_(max-height:540px)]:mt-0.5">
              <div className="text-[20px] sm:text-[24px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[17px] font-semibold tabular-nums tracking-[-0.025em] text-neutral-950 dark:text-white leading-tight whitespace-nowrap">
                {ulDisplay.val}{' '}
                <span className="text-[11px] sm:text-[12px] font-medium text-neutral-400 dark:text-neutral-500">
                  {ulDisplay.unit}
                </span>
              </div>
              <span className="hidden sm:inline [@media(orientation:landscape)_and_(max-height:540px)]:inline text-[10.5px] font-mono tabular-nums text-neutral-400 dark:text-neutral-500 whitespace-nowrap">
                {(speedMetrics.upload / 8).toFixed(1)} MB/s
              </span>
            </div>
          </div>

          {/* 网络延迟 */}
          <div
            className={`px-3 py-2 sm:px-4 sm:py-3 [@media(orientation:landscape)_and_(max-height:540px)]:px-2.5 [@media(orientation:landscape)_and_(max-height:540px)]:py-1.5 rounded-[18px] sm:rounded-[20px] [@media(orientation:landscape)_and_(max-height:540px)]:rounded-[16px] ${surfaceClass} ${
              isSpeedTesting && speedPhase === 'ping'
                ? 'border-[#FF9F0A]/70 ring-1 ring-[#FF9F0A]/20'
                : pingStatus.ringClass
            } flex flex-col justify-between transition-colors`}
          >
            <div className="flex items-center justify-between gap-2 text-[11px] sm:text-[12px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[10.5px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                <Activity className={`w-3.5 h-3.5 shrink-0 ${pingStatus.iconClass}`} strokeWidth={2} />
                网络延迟
              </span>
              <span className={`font-semibold truncate ${pingStatus.textClass}`}>
                {pingStatus.label}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-1 [@media(orientation:landscape)_and_(max-height:540px)]:mt-0.5">
              <div
                className={`text-[20px] sm:text-[24px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[17px] font-semibold tabular-nums tracking-[-0.025em] leading-tight whitespace-nowrap ${pingStatus.valueClass}`}
              >
                {effectivePing > 0 ? effectivePing : '--'}{' '}
                <span className="text-[11px] sm:text-[12px] font-medium text-neutral-400 dark:text-neutral-500">
                  ms
                </span>
              </div>
              <span className="text-[10.5px] font-mono tabular-nums text-neutral-400 dark:text-neutral-500 whitespace-nowrap">
                抖动 {effectivePing > 0 || speedMetrics.jitter > 0 ? `${speedMetrics.jitter}ms` : '--'}
              </span>
            </div>
          </div>

          {/* 节点位置 */}
          <div
            className={`px-3 py-2 sm:px-4 sm:py-3 [@media(orientation:landscape)_and_(max-height:540px)]:px-2.5 [@media(orientation:landscape)_and_(max-height:540px)]:py-1.5 rounded-[18px] sm:rounded-[20px] [@media(orientation:landscape)_and_(max-height:540px)]:rounded-[16px] ${surfaceClass} flex flex-col justify-between`}
          >
            <div className="flex items-center justify-between gap-2 text-[11px] sm:text-[12px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[10.5px]">
              <span className="inline-flex items-center gap-1.5 font-medium text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                <MapPin className="w-3.5 h-3.5 text-amber-500 dark:text-[#FF9F0A] shrink-0" strokeWidth={2} />
                节点位置
              </span>
              <span className="font-mono font-medium text-neutral-400 dark:text-neutral-500 truncate">
                {netInfo.countryCode || '--'}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-1 [@media(orientation:landscape)_and_(max-height:540px)]:mt-0.5 min-w-0">
              <div className="text-[16px] sm:text-[20px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[15px] font-semibold tracking-[-0.02em] text-neutral-950 dark:text-white leading-tight truncate">
                {netInfo.city || netInfo.country || '--'}
              </div>
              <span className="hidden sm:inline [@media(orientation:landscape)_and_(max-height:540px)]:hidden text-[10.5px] font-mono text-neutral-400 dark:text-neutral-500 truncate max-w-[110px]">
                {netInfo.asn && netInfo.asn !== '--' ? netInfo.asn : netInfo.region || ''}
              </span>
            </div>
          </div>
        </section>

        {/* Zone C: Grouped Exit Diagnostics & 2×3 Isolated Node Latency Matrix */}
        <aside
          aria-label="链路诊断与节点延迟"
          className="order-3 shrink-0 col-span-6 lg:col-span-5 row-start-1 md:min-h-0 md:h-full [@media(orientation:landscape)_and_(min-width:560px)]:min-h-0 [@media(orientation:landscape)_and_(min-width:560px)]:h-full flex flex-col gap-1.5 sm:gap-3 [@media(orientation:landscape)_and_(max-height:540px)]:gap-1.5"
        >
          {/* Card 1: Apple Inset Grouped Exit Diagnostics */}
          <div
            className={`rounded-[20px] sm:rounded-[26px] [@media(orientation:landscape)_and_(max-height:540px)]:rounded-[18px] ${surfaceClass} px-3 py-2 sm:px-5 sm:py-3.5 [@media(orientation:landscape)_and_(max-height:540px)]:px-3 [@media(orientation:landscape)_and_(max-height:540px)]:py-1.5 flex flex-col justify-between md:flex-1 md:min-h-0 [@media(orientation:landscape)_and_(min-width:560px)]:flex-1 [@media(orientation:landscape)_and_(min-width:560px)]:min-h-0`}
          >
            <div className="flex items-center justify-between gap-2 pb-1.5 sm:pb-2 [@media(orientation:landscape)_and_(max-height:540px)]:pb-1 border-b border-black/[0.06] dark:border-white/[0.08]">
              <h3 className="text-[12px] sm:text-[13px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[11px] font-semibold text-neutral-900 dark:text-neutral-100 tracking-tight">
                出口与分流诊断
              </h3>
              <button
                type="button"
                onClick={handleRefreshDiagnostics}
                aria-label="刷新出口与节点诊断"
                title="刷新出口与节点诊断"
                className="w-7 h-7 [@media(orientation:landscape)_and_(max-height:540px)]:w-6 [@media(orientation:landscape)_and_(max-height:540px)]:h-6 rounded-full text-neutral-500 dark:text-neutral-400 hover:text-[#007AFF] dark:hover:text-[#0A84FF] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isAnyProbing ? 'animate-spin text-[#007AFF] dark:text-[#0A84FF]' : ''}`}
                  strokeWidth={2}
                />
              </button>
            </div>

            <div className="flex-1 flex flex-col justify-evenly text-[11px] sm:text-[12.5px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[11px]">
              {/* 公网 IP */}
              <div className="flex items-center justify-between gap-2 py-1.5 sm:py-2 [@media(orientation:landscape)_and_(max-height:540px)]:py-1">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <span className="text-neutral-500 dark:text-neutral-400 shrink-0 whitespace-nowrap w-[60px] sm:w-[74px] [@media(orientation:landscape)_and_(max-height:540px)]:w-[56px]">
                    公网 IP
                  </span>
                  <span className="font-mono tabular-nums font-medium text-neutral-900 dark:text-neutral-100 min-w-0 truncate">
                    {renderedPublicIp}
                  </span>
                  {publicIpDisplay && publicIpDisplay !== '--' && (
                    <div className="inline-flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setIsIpMasked((prev) => !prev)}
                        aria-label={isIpMasked ? '显示完整 IP' : '隐藏 IP'}
                        title={isIpMasked ? '显示完整 IP' : '隐藏 IP'}
                        className="w-6 h-6 rounded-md text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center justify-center transition-colors cursor-pointer"
                      >
                        {isIpMasked ? (
                          <EyeOff className="w-3.5 h-3.5" strokeWidth={1.75} />
                        ) : (
                          <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void handleCopyPublicIp();
                        }}
                        aria-label="复制公网 IP"
                        title="复制公网 IP"
                        className="w-6 h-6 rounded-md text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center justify-center transition-colors cursor-pointer"
                      >
                        {ipCopied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" strokeWidth={2} />
                        ) : (
                          <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                        )}
                      </button>
                    </div>
                  )}
                </div>
                <span className={`text-[10.5px] sm:text-[11px] font-semibold shrink-0 whitespace-nowrap ${routeTextClass}`}>
                  {netInfo.routeDiagnosis || '直连网络'}
                </span>
              </div>

              {/* DNS 出口 */}
              <div className="flex items-center justify-between gap-2 py-1.5 sm:py-2 [@media(orientation:landscape)_and_(max-height:540px)]:py-1 border-t border-black/[0.05] dark:border-white/[0.06]">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <span className="text-neutral-500 dark:text-neutral-400 shrink-0 whitespace-nowrap w-[60px] sm:w-[74px] [@media(orientation:landscape)_and_(max-height:540px)]:w-[56px]">
                    DNS 出口
                  </span>
                  <span className="font-mono tabular-nums text-neutral-900 dark:text-neutral-100 min-w-0 truncate">
                    {netInfo.dnsExit}
                  </span>
                </div>
                {netInfo.isp && netInfo.isp !== '--' && (
                  <span className="text-[10.5px] sm:text-[11px] text-neutral-400 dark:text-neutral-500 shrink-0 truncate max-w-[116px]">
                    {netInfo.isp}
                  </span>
                )}
              </div>

              {/* WebRTC 出口 */}
              <div className="flex items-center justify-between gap-2 py-1.5 sm:py-2 [@media(orientation:landscape)_and_(max-height:540px)]:py-1 border-t border-black/[0.05] dark:border-white/[0.06]">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <span className="text-neutral-500 dark:text-neutral-400 shrink-0 whitespace-nowrap w-[60px] sm:w-[74px] [@media(orientation:landscape)_and_(max-height:540px)]:w-[56px]">
                    WebRTC
                  </span>
                  <span
                    className="font-mono tabular-nums font-medium text-neutral-900 dark:text-neutral-100 min-w-0 truncate"
                    title={webrtcIps.map((i) => i.display).join(', ')}
                  >
                    {webrtcDiagnosis.displayText}
                    {webrtcDiagnosis.extraCount > 0 ? ` +${webrtcDiagnosis.extraCount}` : ''}
                  </span>
                </div>
                <span className={`text-[10.5px] sm:text-[11px] font-semibold shrink-0 whitespace-nowrap ${webrtcTextClass}`}>
                  {webrtcDiagnosis.badgeLabel}
                </span>
              </div>
            </div>
          </div>

          {/* Card 2: 2×3 Isolated Node Latency Probe Matrix */}
          <div
            className={`rounded-[20px] sm:rounded-[26px] [@media(orientation:landscape)_and_(max-height:540px)]:rounded-[18px] ${surfaceClass} px-3 py-2 sm:px-5 sm:py-3.5 [@media(orientation:landscape)_and_(max-height:540px)]:px-3 [@media(orientation:landscape)_and_(max-height:540px)]:py-1.5 flex flex-col md:flex-1 md:min-h-0 [@media(orientation:landscape)_and_(min-width:560px)]:flex-1 [@media(orientation:landscape)_and_(min-width:560px)]:min-h-0`}
          >
            <div className="grid grid-cols-2 gap-2 mb-1.5 [@media(orientation:landscape)_and_(max-height:540px)]:mb-1 text-[10.5px] sm:text-[11px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
              <div className={`px-0.5 truncate ${isGlobalProxy ? 'text-[#007AFF] dark:text-[#0A84FF]' : ''}`}>
                {domesticColumnTitle}
              </div>
              <div className="px-0.5 truncate">国际节点</div>
            </div>

            <div className="flex-1 min-h-0 grid grid-cols-2 gap-1.5 sm:gap-2 [@media(orientation:landscape)_and_(max-height:540px)]:gap-1">
              {SPEED_MATRIX_NODES.map((node) => {
                const state = nodeStates[node.id];
                const tone = getLatencyToneClass(state.latencyMs, state.status);
                return (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => {
                      void probeNodeIsolated(node.id);
                    }}
                    className="min-h-[29px] min-[390px]:min-h-[34px] sm:min-h-[42px] [@media(orientation:landscape)_and_(max-height:540px)]:min-h-[26px] rounded-[12px] sm:rounded-[13px] [@media(orientation:landscape)_and_(max-height:540px)]:rounded-[10px] bg-[#F2F2F7]/85 dark:bg-white/[0.06] hover:bg-[#E5E5EA]/90 dark:hover:bg-white/[0.11] px-2.5 py-0.5 sm:py-1.5 [@media(orientation:landscape)_and_(max-height:540px)]:px-2 [@media(orientation:landscape)_and_(max-height:540px)]:py-0.5 active:scale-[0.98] transition-all duration-150 flex items-center justify-between gap-1.5 cursor-pointer text-left min-w-0"
                    title={`点击单测 ${node.label}`}
                  >
                    <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                      <NodeBrandIcon nodeId={node.id} />
                      <span className="text-[11.5px] sm:text-[12.5px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[10.5px] font-medium text-neutral-900 dark:text-neutral-100 truncate">
                        {node.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums">
                      {state.status === 'probing' ? (
                        <Loader2 className="w-3 h-3 animate-spin text-[#007AFF] dark:text-[#0A84FF]" />
                      ) : (
                        <>
                          <span
                            className={`w-[5px] h-[5px] rounded-full shrink-0 ${tone.dotClass}`}
                            aria-hidden="true"
                          />
                          <span
                            className={`text-[11px] sm:text-[11.5px] [@media(orientation:landscape)_and_(max-height:540px)]:text-[10px] font-semibold ${tone.textClass}`}
                          >
                            {tone.displayText}
                          </span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
};

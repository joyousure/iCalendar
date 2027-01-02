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
  const lastMeasuredPingRef = useRef(0);
  const lastMeasuredJitterRef = useRef(0);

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
    setSpeedMetrics((prev) => ({
      download: 0,
      upload: 0,
      ping: prev.ping > 0 ? prev.ping : lastMeasuredPingRef.current,
      jitter: prev.jitter > 0 ? prev.jitter : lastMeasuredJitterRef.current,
    }));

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
            if (pingMs > 0) {
              lastMeasuredPingRef.current = Math.round(pingMs);
              lastMeasuredJitterRef.current = Math.round(jitterMs);
            }
            setSpeedMetrics((prev) => ({
              ...prev,
              ping: pingMs > 0 ? Math.round(pingMs) : prev.ping,
              jitter: pingMs > 0 ? Math.round(jitterMs) : prev.jitter,
            }));
          } else if (phase === 'download') {
            setSpeedProgress(68);
            setLiveGaugeMbps(valueMbps);
            if (valueMbps > 0) {
              setSpeedSamples((prev) => [...prev.slice(-31), { phase: 'download', mbps: valueMbps }]);
            }
            if (pingMs > 0) {
              lastMeasuredPingRef.current = Math.round(pingMs);
              lastMeasuredJitterRef.current = Math.round(jitterMs);
            }
            setSpeedMetrics((prev) => ({
              ...prev,
              download: valueMbps,
              ping: pingMs > 0 ? Math.round(pingMs) : prev.ping,
              jitter: pingMs > 0 ? Math.round(jitterMs) : prev.jitter,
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

      const finalPing =
        result.pingMs > 0
          ? Math.round(result.pingMs)
          : lastMeasuredPingRef.current > 0
          ? Math.round(lastMeasuredPingRef.current)
          : 0;
      const finalJitter =
        result.pingMs > 0 || result.jitterMs > 0
          ? Math.round(result.jitterMs)
          : lastMeasuredJitterRef.current;

      if (finalPing > 0) lastMeasuredPingRef.current = finalPing;
      if (finalPing > 0 || finalJitter > 0) lastMeasuredJitterRef.current = finalJitter;

      setConsumedBytes(result.consumedBytes);
      setSpeedMetrics((prev) => ({
        download: result.downloadMbps,
        upload: result.uploadMbps,
        ping: finalPing > 0 ? finalPing : prev.ping,
        jitter: finalPing > 0 || finalJitter > 0 ? finalJitter : prev.jitter,
      }));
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

  // Optical Arc Gauge Ratio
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
  const okNodeLatencies = SPEED_MATRIX_NODES.map((n) => nodeStates[n.id])
    .filter((s) => s.status === 'ok' && typeof s.latencyMs === 'number' && s.latencyMs > 0)
    .map((s) => s.latencyMs as number);
  const avgNodePing =
    okNodeLatencies.length > 0
      ? Math.round(okNodeLatencies.reduce((sum, v) => sum + v, 0) / okNodeLatencies.length)
      : 0;
  const effectivePing = Math.round(
    speedMetrics.ping > 0
      ? speedMetrics.ping
      : lastMeasuredPingRef.current > 0
      ? lastMeasuredPingRef.current
      : speedPhase === 'done'
      ? avgNodePing || netInfo.latencyMs || previousSnapshot?.pingMs || 0
      : isSpeedTesting
      ? netInfo.latencyMs || 0
      : 0
  );
  const effectiveJitter = Math.round(
    speedMetrics.jitter > 0
      ? speedMetrics.jitter
      : lastMeasuredJitterRef.current > 0
      ? lastMeasuredJitterRef.current
      : speedPhase === 'done' && previousSnapshot?.jitterMs
      ? previousSnapshot.jitterMs
      : 0
  );
  const hasEffectiveJitter = effectivePing > 0 || effectiveJitter > 0;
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
        showBadge: false,
        badgeDotClass: '',
        badgeClass: '',
        textClass: 'text-neutral-400 dark:text-neutral-500',
        valueClass: 'text-[#1D1D1F] dark:text-white',
        iconClass: 'text-neutral-400 dark:text-neutral-500',
        ringClass: 'border-black/[0.06] dark:border-white/[0.09]',
      };
    }
    if (effectivePing < 100) {
      return {
        label: effectivePing <= 45 ? '极佳' : '良好',
        showBadge: false,
        badgeDotClass: '',
        badgeClass: '',
        textClass: 'text-emerald-600 dark:text-[#30D158]',
        valueClass: 'text-[#1D1D1F] dark:text-white',
        iconClass: 'text-emerald-600 dark:text-[#30D158]',
        ringClass: 'border-emerald-500/20 dark:border-[#30D158]/20',
      };
    }
    if (effectivePing <= 300) {
      return {
        label: '常规',
        showBadge: false,
        badgeDotClass: '',
        badgeClass: '',
        textClass: 'text-neutral-500 dark:text-neutral-400',
        valueClass: 'text-[#1D1D1F] dark:text-white',
        iconClass: 'text-[#007AFF] dark:text-[#0A84FF]',
        ringClass: 'border-black/[0.06] dark:border-white/[0.09]',
      };
    }
    if (effectivePing <= 800) {
      return {
        label: '偏高',
        showBadge: true,
        badgeDotClass: 'bg-amber-500 dark:bg-[#FF9F0A]',
        badgeClass: 'bg-black/[0.045] dark:bg-white/[0.08] text-[#6E6E73] dark:text-[#AEAEB2] border border-black/[0.05] dark:border-white/[0.09]',
        textClass: 'text-amber-700 dark:text-amber-300',
        valueClass: 'text-[#1D1D1F] dark:text-white',
        iconClass: 'text-amber-600 dark:text-[#FF9F0A]',
        ringClass: 'border-amber-500/25 dark:border-[#FF9F0A]/25',
      };
    }
    return {
      label: '过高',
      showBadge: true,
      badgeDotClass: 'bg-rose-500/85 dark:bg-[#FF453A]',
      badgeClass: 'bg-black/[0.045] dark:bg-white/[0.08] text-[#6E6E73] dark:text-[#AEAEB2] border border-black/[0.05] dark:border-white/[0.09]',
      textClass: 'text-rose-600 dark:text-rose-400',
      valueClass: 'text-[#1D1D1F] dark:text-white',
      iconClass: 'text-rose-500 dark:text-[#FF453A]',
      ringClass: 'border-rose-500/25 dark:border-[#FF453A]/25',
    };
  })();

  const isGlobalProxy = netInfo.routeDiagnosis === '全局代理';
  const domesticColumnTitle = isGlobalProxy ? '国内（代理中）' : '国内节点';
  const isAnyProbing =
    publicIpStatus === 'loading' ||
    webrtcStatus === 'probing' ||
    SPEED_MATRIX_NODES.some((n) => nodeStates[n.id].status === 'probing');

  const [isIpMasked, setIsIpMasked] = useState(true);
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
      if (parts.length === 4) return `${parts[0]}.${parts[1]}.**.${parts[3]}`;
    }
    if (trimmed.includes(':')) {
      const parts = trimmed.split(':');
      if (parts.length >= 3) return `${parts[0]}:**:${parts[parts.length - 1]}`;
    }
    return trimmed;
  };

  const maskIpValue = (raw: string) => {
    if (!isIpMasked || !raw || raw === '--') return raw;
    return raw
      .split('/')
      .map((seg) => maskSingleIp(seg))
      .join(' / ');
  };

  const renderedPublicIp = useMemo(() => maskIpValue(publicIpDisplay), [isIpMasked, publicIpDisplay]);
  const renderedDnsExit = useMemo(() => maskIpValue(netInfo.dnsExit), [isIpMasked, netInfo.dnsExit]);
  const renderedWebRtcText = useMemo(() => {
    const txt = webrtcDiagnosis.displayText;
    if (!isIpMasked || !txt || txt === '--') return txt;
    return txt.replace(
      /\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b/g,
      '$1.$2.**.$4'
    );
  }, [isIpMasked, webrtcDiagnosis.displayText]);

  const handleCopyPublicIp = useCallback(async () => {
    if (!publicIpDisplay || publicIpDisplay === '--') return;
    try {
      await navigator.clipboard.writeText(publicIpDisplay);
      setIpCopied(true);
      showToast('已复制公网 IP');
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
    'bg-white/95 dark:bg-[#1C1C1E]/95 [.amoled-mode_&]:bg-[#111113] border border-black/[0.06] dark:border-white/[0.09] shadow-[0_1px_2px_rgba(0,0,0,0.03),0_10px_28px_rgba(0,0,0,0.025)] dark:shadow-none';

  return (
    <div className="h-full landscape:h-[100dvh] landscape:min-h-0 w-full flex flex-col overflow-hidden bg-[#F2F2F7] dark:bg-black [.amoled-mode_&]:bg-black pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] portrait:sm:px-6 landscape:pl-[max(1rem,env(safe-area-inset-left))] landscape:pr-[max(1rem,env(safe-area-inset-right))] pt-[max(0.45rem,var(--safe-top,env(safe-area-inset-top)))] portrait:sm:pt-3.5 landscape:pt-[max(0.3rem,var(--safe-top,env(safe-area-inset-top)))] pb-[max(0.6rem,env(safe-area-inset-bottom))] portrait:sm:pb-4 landscape:pb-[max(0.35rem,env(safe-area-inset-bottom))]">
      {/* 1. Apple Minimal Single-Line Header */}
      <header className="shrink-0 min-h-[40px] portrait:sm:min-h-[46px] landscape:min-h-[32px] flex items-center justify-between gap-3 mb-2 portrait:sm:mb-3 landscape:mb-1">
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h2 className="text-[18px] portrait:sm:text-[22px] landscape:text-[15.5px] font-bold tracking-[-0.025em] text-neutral-950 dark:text-white whitespace-nowrap shrink-0">
            网络测速
          </h2>
          <div className="inline-flex items-center gap-1.5 text-[12px] landscape:text-[11px] font-medium text-neutral-500 dark:text-neutral-400 tabular-nums truncate">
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
          className="landscape:min-w-[32px] landscape:min-h-[32px] landscape:w-8 landscape:h-8"
          onClick={() => {
            abortAllSpeedRequests();
            onClose();
          }}
        />
      </header>

      {/* 2. Single-Screen Layout: Vertical Stack (Portrait) / 5:7 Two-Column Split (Landscape & lg+) */}
      <main className="flex-1 min-h-0 flex flex-col gap-2.5 sm:gap-3.5 landscape:grid landscape:grid-cols-12 lg:grid lg:grid-cols-12 landscape:gap-3.5 lg:gap-4 landscape:items-center lg:items-center max-w-4xl landscape:max-w-5xl lg:max-w-5xl w-full mx-auto overflow-y-auto portrait:md:overflow-hidden landscape:overflow-y-auto overscroll-contain">
        {/* Tier 1 / Left 5 Cols: Optical Speedometer Card + Action CTA */}
        <section
          aria-label="速率仪表盘"
          className={`shrink-0 landscape:col-span-5 lg:col-span-5 relative overflow-hidden rounded-[22px] sm:rounded-[26px] ${surfaceClass} px-3 portrait:sm:px-6 landscape:px-3 lg:px-5 py-3 portrait:sm:py-4 landscape:py-2 [@media(orientation:landscape)_and_(max-height:460px)]:py-1.5 [@media(orientation:landscape)_and_(min-height:541px)]:py-3.5 select-none`}
        >
          {/* Ambient radial aura matching active phase */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 transition-opacity duration-300"
            style={{
              background: `radial-gradient(55% 80% at 24% 50%, ${phaseColor}${
                isSpeedTesting ? '1A' : speedPhase === 'done' ? '12' : '08'
              } 0%, transparent 72%)`,
            }}
          />

          <div className="relative z-10 grid grid-cols-12 landscape:flex landscape:flex-col lg:flex lg:flex-col items-center landscape:items-stretch lg:items-stretch gap-2 portrait:sm:gap-6 landscape:gap-1.5 [@media(orientation:landscape)_and_(min-height:541px)]:gap-2.5 portrait:lg:gap-3">
            {/* Optical Arc Gauge Dial */}
            <div className="col-span-5 landscape:w-full lg:w-full flex flex-col items-center justify-center">
              <div className="relative w-full max-w-[152px] portrait:sm:max-w-[230px] portrait:lg:max-w-[230px] landscape:max-w-[168px] [@media(orientation:landscape)_and_(min-height:600px)]:max-w-[210px] [@media(orientation:landscape)_and_(max-height:540px)]:max-w-[136px] [@media(orientation:landscape)_and_(max-height:440px)]:max-w-[120px] aspect-[220/152] pb-1 [@media(orientation:landscape)_and_(max-height:440px)]:pb-0.5 flex items-center justify-center">
                {(() => {
                  const optCx = 110;
                  const optCy = 104;
                  const optR = 82;
                  const optStart = 152;
                  const optSweep = 236;
                  const optCirc = 2 * Math.PI * optR;
                  const optLen = optCirc * (optSweep / 360);
                  const optOffset = optLen * (1 - gaugeRatio);
                  const endRad = ((optStart + gaugeRatio * optSweep) * Math.PI) / 180;
                  const beadX = optCx + optR * Math.cos(endRad);
                  const beadY = optCy + optR * Math.sin(endRad);
                  return (
                    <svg
                      className="w-full h-full overflow-visible"
                      viewBox="0 0 220 152"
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
                        <filter id="higArcGlow" x="-25%" y="-25%" width="150%" height="150%">
                          <feGaussianBlur stdDeviation="4" />
                        </filter>
                      </defs>

                      {/* Translucent recessed hairline outer ring */}
                      <circle
                        cx={optCx}
                        cy={optCy}
                        r={optR + 10}
                        transform={`rotate(${optStart} ${optCx} ${optCy})`}
                        fill="transparent"
                        className="stroke-black/[0.05] dark:stroke-white/[0.08]"
                        strokeWidth="0.8"
                        strokeDasharray={`${(2 * Math.PI * (optR + 10) * optSweep) / 360} ${2 * Math.PI * (optR + 10)}`}
                        strokeLinecap="round"
                      />

                      {/* Translucent recessed groove base track */}
                      <circle
                        cx={optCx}
                        cy={optCy}
                        r={optR}
                        transform={`rotate(${optStart} ${optCx} ${optCy})`}
                        fill="transparent"
                        className="stroke-black/[0.06] dark:stroke-white/[0.09]"
                        strokeWidth="12"
                        strokeDasharray={`${optLen} ${optCirc}`}
                        strokeLinecap="round"
                      />

                      {/* Soft luminous glow under progress arc */}
                      {gaugeRatio > 0 && (
                        <circle
                          cx={optCx}
                          cy={optCy}
                          r={optR}
                          transform={`rotate(${optStart} ${optCx} ${optCy})`}
                          fill="transparent"
                          stroke={activeArcGrad}
                          strokeWidth="15"
                          strokeOpacity="0.3"
                          strokeDasharray={`${optLen} ${optCirc}`}
                          strokeDashoffset={optOffset}
                          strokeLinecap="round"
                          filter="url(#higArcGlow)"
                          className="transition-[stroke-dashoffset] duration-150"
                        />
                      )}

                      {/* Active optical gradient arc */}
                      <circle
                        cx={optCx}
                        cy={optCy}
                        r={optR}
                        transform={`rotate(${optStart} ${optCx} ${optCy})`}
                        fill="transparent"
                        stroke={activeArcGrad}
                        strokeWidth="11.5"
                        strokeDasharray={`${optLen} ${optCirc}`}
                        strokeDashoffset={optOffset}
                        strokeLinecap="round"
                        className="transition-[stroke-dashoffset] duration-150"
                      />

                      {/* 1px specular sheen along arc */}
                      {gaugeRatio > 0 && (
                        <circle
                          cx={optCx}
                          cy={optCy}
                          r={optR}
                          transform={`rotate(${optStart} ${optCx} ${optCy})`}
                          fill="transparent"
                          stroke="#FFFFFF"
                          strokeWidth="1.5"
                          strokeOpacity="0.4"
                          strokeDasharray={`${optLen} ${optCirc}`}
                          strokeDashoffset={optOffset}
                          strokeLinecap="round"
                          className="transition-[stroke-dashoffset] duration-150"
                        />
                      )}

                      {/* Specular endpoint bead */}
                      {gaugeRatio > 0.01 && (
                        <circle
                          cx={beadX}
                          cy={beadY}
                          r="4.5"
                          fill="#FFFFFF"
                          stroke={phaseColor}
                          strokeWidth="2"
                          className="transition-all duration-150"
                        />
                      )}

                      {/* Minimal scale endpoints */}
                      <text
                        x={optCx - 66}
                        y={optCy + 42}
                        fontSize="9"
                        textAnchor="middle"
                        className="fill-neutral-400 dark:fill-neutral-500 font-mono tabular-nums"
                      >
                        0
                      </text>
                      <text
                        x={optCx + 66}
                        y={optCy + 42}
                        fontSize="9"
                        textAnchor="middle"
                        className="fill-neutral-400 dark:fill-neutral-500 font-mono tabular-nums"
                      >
                        10G
                      </text>
                    </svg>
                  );
                })()}

                {/* Centered giant tabular-nums digital readout */}
                <div className="pointer-events-none absolute inset-x-0 top-[43%] [@media(orientation:landscape)_and_(max-height:440px)]:top-[40%] flex flex-col items-center text-center">
                  <span
                    className={`text-[28px] portrait:sm:text-[36px] landscape:text-[26px] [@media(orientation:landscape)_and_(min-height:600px)]:text-[32px] [@media(orientation:landscape)_and_(max-height:440px)]:text-[22px] font-semibold font-mono tabular-nums tracking-[-0.03em] leading-none transition-colors ${
                      isSpeedTesting || speedPhase === 'done' || activeMbps > 0
                        ? 'text-neutral-950 dark:text-white'
                        : 'text-neutral-300 dark:text-neutral-600'
                    }`}
                  >
                    {isSpeedTesting || speedPhase === 'done' || activeMbps > 0
                      ? centerDisplay.val
                      : '0.0'}
                  </span>
                  <span className="text-[10.5px] portrait:sm:text-[11.5px] landscape:text-[10px] [@media(orientation:landscape)_and_(max-height:440px)]:text-[9.5px] font-medium text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
                    {centerDisplay.unit}
                  </span>
                </div>
              </div>

              <div className="w-full max-w-[168px] h-[16px] landscape:h-[12px] [@media(orientation:landscape)_and_(max-height:440px)]:h-[11px] flex items-center justify-center mt-2 landscape:mt-0.5 overflow-hidden">
                {sparkline ? (
                  <svg
                    className="w-full h-full block"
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
                  </svg>
                ) : (
                  <span className="text-[10.5px] font-medium text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                    {stageLabel}
                  </span>
                )}
              </div>
            </div>

            {/* Stacked Equal-Width Download / Upload / Latency+Jitter + Primary Capsule CTA */}
            <div className="col-span-7 landscape:w-full lg:w-full min-w-0 flex flex-col justify-between gap-2 landscape:gap-1.5">
              <div className="space-y-1.5 landscape:space-y-1">
                {/* Download */}
                <div
                  className={`flex items-center justify-between gap-1.5 px-2 sm:px-3 landscape:px-2.5 py-1.5 landscape:py-1 [@media(orientation:landscape)_and_(max-height:440px)]:py-[3px] rounded-[12px] bg-[#F8F8FA] dark:bg-[#2C2C2E] border transition-colors ${
                    isSpeedTesting && speedPhase === 'download'
                      ? 'border-[#007AFF]/50'
                      : 'border-black/[0.04] dark:border-white/[0.09]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-[12px] landscape:text-[11px] font-medium text-neutral-500 dark:text-neutral-400 whitespace-nowrap shrink-0">
                    <Download className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#0A84FF]" strokeWidth={2} />
                    <span>下载</span>
                  </span>
                  <div className="flex items-baseline gap-1 font-mono tabular-nums whitespace-nowrap shrink-0">
                    <span className="text-[14px] portrait:sm:text-[18px] landscape:text-[14px] [@media(orientation:landscape)_and_(max-height:440px)]:text-[13px] font-semibold text-neutral-950 dark:text-white leading-none">
                      {dlDisplay.val}
                    </span>
                    <span className="text-[10px] text-neutral-400">{dlDisplay.unit}</span>
                  </div>
                </div>

                {/* Upload */}
                <div
                  className={`flex items-center justify-between gap-1.5 px-2 sm:px-3 landscape:px-2.5 py-1.5 landscape:py-1 [@media(orientation:landscape)_and_(max-height:440px)]:py-[3px] rounded-[12px] bg-[#F8F8FA] dark:bg-[#2C2C2E] border transition-colors ${
                    isSpeedTesting && speedPhase === 'upload'
                      ? 'border-[#30D158]/50'
                      : 'border-black/[0.04] dark:border-white/[0.09]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-[12px] landscape:text-[11px] font-medium text-neutral-500 dark:text-neutral-400 whitespace-nowrap shrink-0">
                    <Upload className="w-3.5 h-3.5 text-emerald-600 dark:text-[#30D158]" strokeWidth={2} />
                    <span>上传</span>
                  </span>
                  <div className="flex items-baseline gap-1 font-mono tabular-nums whitespace-nowrap shrink-0">
                    <span className="text-[14px] portrait:sm:text-[18px] landscape:text-[14px] [@media(orientation:landscape)_and_(max-height:440px)]:text-[13px] font-semibold text-neutral-950 dark:text-white leading-none">
                      {ulDisplay.val}
                    </span>
                    <span className="text-[10px] text-neutral-400">{ulDisplay.unit}</span>
                  </div>
                </div>

                {/* Ping & Jitter */}
                <div
                  className={`flex flex-wrap landscape:flex-nowrap items-center justify-between gap-x-1.5 landscape:gap-x-1 gap-y-1 px-2 sm:px-3 landscape:px-2 py-1.5 landscape:py-1 [@media(orientation:landscape)_and_(max-height:440px)]:py-[3px] rounded-[12px] bg-[#F8F8FA] dark:bg-[#2C2C2E] border transition-colors ${
                    isSpeedTesting && speedPhase === 'ping'
                      ? 'border-[#FF9F0A]/50'
                      : 'border-black/[0.04] dark:border-white/[0.09]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1 text-[11px] sm:text-[12px] landscape:text-[11px] font-medium text-neutral-500 dark:text-neutral-400 whitespace-nowrap min-w-0">
                    <Activity className={`w-3.5 h-3.5 shrink-0 ${pingStatus.iconClass}`} strokeWidth={2} />
                    <span>延迟/抖动</span>
                    {pingStatus.showBadge && (
                      <span className={`inline-flex items-center gap-1 px-1.5 landscape:px-1 py-[1px] rounded-full text-[9.5px] landscape:text-[9px] font-medium leading-tight shrink-0 ${pingStatus.badgeClass}`}>
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${pingStatus.badgeDotClass}`} aria-hidden="true" />
                        {pingStatus.label}
                      </span>
                    )}
                  </span>
                  <div className="flex items-baseline gap-0.5 sm:gap-1 font-mono tabular-nums whitespace-nowrap shrink-0 ml-auto">
                    <span className="text-[12px] portrait:sm:text-[14px] landscape:text-[12px] font-semibold leading-none text-[#1D1D1F] dark:text-white tabular-nums">
                      {effectivePing > 0 ? `${effectivePing}ms` : '--'}
                    </span>
                    <span className="text-[10.5px] sm:text-[11.5px] font-medium text-neutral-400 dark:text-neutral-500">
                      /
                    </span>
                    <span className="text-[12px] portrait:sm:text-[14px] landscape:text-[12px] font-semibold leading-none text-[#1D1D1F] dark:text-white tabular-nums">
                      {effectivePing > 0 || hasEffectiveJitter ? `${effectiveJitter}ms` : '--'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Action CTA & Status Meta */}
              <div className="flex flex-col gap-1 landscape:gap-0.5 pt-0.5 landscape:pt-0">
                {isSpeedTesting ? (
                  <button
                    type="button"
                    onClick={abortAllSpeedRequests}
                    className="w-full cursor-pointer active:scale-[0.97] transition-all duration-150 min-h-[40px] landscape:min-h-[32px] [@media(orientation:landscape)_and_(max-height:440px)]:min-h-[30px] px-4 py-1.5 landscape:py-1 rounded-full bg-rose-500/12 hover:bg-rose-500/18 text-rose-600 dark:text-rose-400 border border-rose-500/20 text-[13px] landscape:text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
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
                    className="w-full cursor-pointer active:scale-[0.97] transition-all duration-150 min-h-[40px] landscape:min-h-[32px] [@media(orientation:landscape)_and_(max-height:440px)]:min-h-[30px] px-4 py-1.5 landscape:py-1 rounded-full bg-[#007AFF] hover:brightness-105 dark:bg-[#0A84FF] text-white text-[13px] landscape:text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_4px_14px_rgba(0,122,255,0.28)]"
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

                <div className="flex items-center justify-between gap-2 text-[10px] landscape:text-[9.5px] landscape:leading-tight font-medium text-neutral-400 dark:text-neutral-500 px-0.5 tabular-nums">
                  <span className="truncate">
                    {speedPhase === 'done'
                      ? `${downloadTag} · ${uploadTag}`
                      : isSpeedTesting
                      ? `${stageLabel} ${speedProgress}%`
                      : `位置: ${netInfo.city || netInfo.country || '--'}`}
                  </span>
                  {deltaSummary ? (
                    <span className="shrink-0 whitespace-nowrap">{deltaSummary.formattedLine}</span>
                  ) : (
                    <span className="inline-flex items-center gap-0.5 shrink-0 whitespace-nowrap">
                      <MapPin className="w-2.5 h-2.5" />
                      {netInfo.countryCode || '--'}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Tier 2 / Right 7 Cols: Masked Exit Diagnostics + 2×3 Node Latency Micro-Pill Grid */}
        <section
          aria-label="链路诊断与节点延迟"
          className="flex-1 landscape:flex-none lg:flex-none landscape:col-span-7 lg:col-span-7 min-h-0 flex flex-col gap-2.5 portrait:sm:gap-3 landscape:gap-1.5 [@media(orientation:landscape)_and_(min-height:541px)]:gap-2.5"
        >
          {/* Card 1: Masked Exit & Route Diagnostics */}
          <div className={`shrink-0 rounded-[20px] sm:rounded-[22px] ${surfaceClass} px-3.5 portrait:sm:px-5 landscape:px-3.5 py-2.5 portrait:sm:py-3 landscape:py-1.5 [@media(orientation:landscape)_and_(min-height:541px)]:py-2.5`}>
            <div className="flex items-center justify-between gap-2 pb-1.5 landscape:pb-1 border-b border-black/[0.06] dark:border-white/[0.09]">
              <h3 className="text-[12px] sm:text-[13px] font-semibold text-neutral-900 dark:text-neutral-100 tracking-tight whitespace-nowrap">
                出口与分流诊断
              </h3>
              <div className="flex items-center gap-1 shrink-0">
                <span className={`text-[10.5px] font-semibold whitespace-nowrap ${routeTextClass}`}>
                  {netInfo.routeDiagnosis || '直连网络'}
                </span>
                <button
                  type="button"
                  onClick={() => setIsIpMasked((prev) => !prev)}
                  aria-label={isIpMasked ? '显示完整 IP' : '隐藏完整 IP'}
                  title={isIpMasked ? '显示完整 IP' : '隐藏完整 IP'}
                  className="w-7 h-7 landscape:w-6 landscape:h-6 rounded-full text-neutral-500 dark:text-neutral-400 hover:text-[#007AFF] dark:hover:text-[#0A84FF] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] flex items-center justify-center transition-colors cursor-pointer"
                >
                  {isIpMasked ? (
                    <EyeOff className="w-3.5 h-3.5" strokeWidth={1.85} />
                  ) : (
                    <Eye className="w-3.5 h-3.5" strokeWidth={1.85} />
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleRefreshDiagnostics}
                  aria-label="刷新出口与节点诊断"
                  title="刷新出口与节点诊断"
                  className="w-7 h-7 landscape:w-6 landscape:h-6 rounded-full text-neutral-500 dark:text-neutral-400 hover:text-[#007AFF] dark:hover:text-[#0A84FF] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isAnyProbing ? 'animate-spin text-[#007AFF] dark:text-[#0A84FF]' : ''}`}
                    strokeWidth={2}
                  />
                </button>
              </div>
            </div>

            <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06] text-[11.5px] sm:text-[12.5px] landscape:leading-tight">
              {/* 公网 IP */}
              <div className="flex items-center justify-between gap-2 py-1.5 landscape:py-1">
                <span className="text-neutral-500 dark:text-neutral-400 shrink-0 whitespace-nowrap w-[62px] sm:w-[74px]">
                  公网 IP
                </span>
                <div className="flex items-center gap-1 min-w-0 flex-1 justify-end">
                  <span className="font-mono tabular-nums font-medium text-neutral-900 dark:text-neutral-100 truncate">
                    {renderedPublicIp}
                  </span>
                  {publicIpDisplay && publicIpDisplay !== '--' && (
                    <button
                      type="button"
                      onClick={() => {
                        void handleCopyPublicIp();
                      }}
                      aria-label="复制公网 IP"
                      title="复制公网 IP"
                      className="w-6 h-6 landscape:w-5 landscape:h-5 rounded-full text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                    >
                      {ipCopied ? (
                        <Check className="w-3 h-3 text-emerald-500" strokeWidth={2.2} />
                      ) : (
                        <Copy className="w-3 h-3" strokeWidth={1.75} />
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* DNS 出口 */}
              <div className="flex items-center justify-between gap-2 py-1.5 landscape:py-1">
                <span className="text-neutral-500 dark:text-neutral-400 shrink-0 whitespace-nowrap w-[62px] sm:w-[74px]">
                  DNS 出口
                </span>
                <div className="flex items-center gap-2 min-w-0 flex-1 justify-end">
                  <span className="font-mono tabular-nums text-neutral-900 dark:text-neutral-100 truncate">
                    {renderedDnsExit}
                  </span>
                  {netInfo.isp && netInfo.isp !== '--' && (
                    <span className="hidden sm:inline text-[10.5px] text-neutral-400 dark:text-neutral-500 shrink-0 whitespace-nowrap">
                      {netInfo.isp}
                    </span>
                  )}
                </div>
              </div>

              {/* WebRTC 出口 */}
              <div className="flex items-center justify-between gap-2 py-1.5 landscape:py-1">
                <span className="text-neutral-500 dark:text-neutral-400 shrink-0 whitespace-nowrap w-[62px] sm:w-[74px]">
                  WebRTC
                </span>
                <div className="flex items-center gap-2 min-w-0 flex-1 justify-end">
                  <span className="font-mono tabular-nums text-neutral-900 dark:text-neutral-100 truncate">
                    {renderedWebRtcText}
                    {webrtcDiagnosis.extraCount > 0 ? ` +${webrtcDiagnosis.extraCount}` : ''}
                  </span>
                  <span className={`text-[10.5px] font-semibold shrink-0 whitespace-nowrap ${webrtcTextClass}`}>
                    {webrtcDiagnosis.badgeLabel}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: 2×3 Isolated Node Latency Micro-Capsule Grid */}
          <div className={`shrink-0 md:flex-1 landscape:flex-none lg:flex-none rounded-[20px] sm:rounded-[22px] ${surfaceClass} px-3.5 portrait:sm:px-5 landscape:px-3.5 py-2.5 portrait:sm:py-3 landscape:py-1.5 [@media(orientation:landscape)_and_(min-height:541px)]:py-2.5 flex flex-col`}>
            <div className="grid grid-cols-2 gap-2 mb-2 landscape:mb-1 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
              <div className={`px-0.5 whitespace-nowrap ${isGlobalProxy ? 'text-[#007AFF] dark:text-[#0A84FF]' : ''}`}>
                {domesticColumnTitle}
              </div>
              <div className="px-0.5 whitespace-nowrap">国际节点</div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:gap-2 landscape:gap-1.5 flex-1">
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
                    className="min-h-[40px] portrait:sm:min-h-[44px] landscape:min-h-[34px] [@media(orientation:landscape)_and_(max-height:540px)]:min-h-[29px] [@media(orientation:landscape)_and_(max-height:440px)]:min-h-[28px] rounded-[14px] landscape:rounded-[12px] bg-[#F8F8FA] dark:bg-[#2C2C2E] hover:bg-black/[0.06] dark:hover:bg-white/[0.11] border border-black/[0.04] dark:border-white/[0.09] px-2.5 py-1.5 landscape:py-0.5 active:scale-[0.98] transition-all duration-150 flex items-center justify-between gap-1.5 cursor-pointer text-left min-w-0"
                    title={`点击单测 ${node.label}`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <NodeBrandIcon nodeId={node.id} />
                      <span className="text-[12px] font-medium text-neutral-900 dark:text-neutral-100 truncate">
                        {node.label}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-mono tabular-nums whitespace-nowrap ${
                        state.status === 'ok' && state.latencyMs !== null && state.latencyMs > 800
                          ? 'bg-rose-500/10 dark:bg-rose-400/12 border-rose-500/20 dark:border-rose-400/20'
                          : state.status === 'ok' && state.latencyMs !== null && state.latencyMs > 300
                          ? 'bg-amber-500/10 dark:bg-amber-400/12 border-amber-500/20 dark:border-amber-400/20'
                          : 'bg-white dark:bg-[#1C1C1E] border-black/[0.05] dark:border-white/[0.09]'
                      }`}
                    >
                      {state.status === 'probing' ? (
                        <Loader2 className="w-3 h-3 animate-spin text-[#007AFF] dark:text-[#0A84FF]" />
                      ) : (
                        <>
                          <span
                            className={`w-[5px] h-[5px] rounded-full shrink-0 ${tone.dotClass}`}
                            aria-hidden="true"
                          />
                          <span
                            className={`text-[11px] font-semibold tabular-nums ${
                              state.status === 'ok' && state.latencyMs !== null
                                ? 'text-[#1D1D1F] dark:text-white'
                                : 'text-neutral-400 dark:text-neutral-500'
                            }`}
                          >
                            {tone.displayText}
                          </span>
                        </>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};

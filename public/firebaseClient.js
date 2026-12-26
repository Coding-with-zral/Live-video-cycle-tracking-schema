import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  getDocFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

export const DEFAULT_RULES_SETTINGS = {
  breakoutViews: 10000,
  breakoutScore: 1,
  underperformerRatio: 0.5,
  lowRetentionFloor: 0.3,
  republishViewsThreshold: 5000,
  republishSharesThreshold: 100,
  alertMinViews: 500,
  alertMinRetention: 0.25,
  faultModes: {
    youtube: 'none',
    tiktok: 'none',
    instagram: 'none',
    x: 'none',
    facebook: 'none',
  },
};

let app = null;
let auth = null;
let db = null;
let googleProvider = null;
let initPromise = null;

export async function initFirebase() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const res = await fetch('/firebase-applet-config.json');
    if (!res.ok) {
      throw new Error('Firebase configuration could not be loaded.');
    }
    const cfg = await res.json();
    app = initializeApp(cfg);
    auth = getAuth(app);
    db = getFirestore(app, cfg.firestoreDatabaseId);
    googleProvider = new GoogleAuthProvider();
    testConnection();
    return { app, auth, db };
  })();
  return initPromise;
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function handleFirestoreError(error, operationType, path) {
  const user = auth?.currentUser;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid || null,
      email: user?.email || null,
      emailVerified: user?.emailVerified ?? null,
      isAnonymous: user?.isAnonymous ?? null,
      tenantId: user?.tenantId || null,
      providerInfo:
        user?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function subscribeAuth(callback) {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function logOut() {
  return signOut(auth);
}

export function getCurrentUser() {
  return auth?.currentUser || null;
}

function makeId(prefix = 'id') {
  const rand = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

function userCol(uid, name) {
  return `users/${uid}/${name}`;
}

export function sanitizeFaultModes(raw = {}) {
  const allowed = ['none', 'http_503', 'rate_limit', 'timeout', 'metrics_unavailable'];
  const keys = ['youtube', 'tiktok', 'instagram', 'x', 'facebook'];
  const out = {};
  for (const k of keys) {
    out[k] = allowed.includes(raw[k]) ? raw[k] : 'none';
  }
  return out;
}

// --- Videos ---
export async function listUserVideos(uid) {
  const path = userCol(uid, 'videos');
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createUserVideo(uid, video) {
  const id = makeId('vid');
  const path = `${userCol(uid, 'videos')}/${id}`;
  const tags = Array.isArray(video.tags)
    ? video.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 20)
    : [];
  const docData = {
    ownerId: uid,
    title: String(video.title || '').trim().slice(0, 200),
    description: String(video.description || '').trim().slice(0, 2000),
    tags,
    file_path: String(video.file_path || '').trim().slice(0, 1000),
    duration: Math.max(0, Math.min(86400, Number(video.duration) || 30)),
    width: Math.max(1, Math.min(16384, Math.round(Number(video.width) || 1080))),
    height: Math.max(1, Math.min(16384, Math.round(Number(video.height) || 1920))),
    fps: Math.max(1, Math.min(240, Math.round(Number(video.fps) || 30))),
    audio_spec: String(video.audio_spec || 'aac 48k').trim().slice(0, 100),
    video_fingerprint: String(video.video_fingerprint || ''),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, userCol(uid, 'videos'), id), docData);
    return { id, ...docData };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteUserVideo(uid, videoId) {
  const path = `${userCol(uid, 'videos')}/${videoId}`;
  try {
    await deleteDoc(doc(db, userCol(uid, 'videos'), videoId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Cycles ---
export async function listUserCycles(uid) {
  const path = userCol(uid, 'cycles');
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createUserCycle(uid, cyclePayload, meta = {}) {
  const cycleId = String(cyclePayload.cycle_id || makeId('cyc'));
  const path = `${userCol(uid, 'cycles')}/${cycleId}`;
  const docData = {
    ownerId: uid,
    cycle_id: cycleId,
    video_id: meta.videoId ? String(meta.videoId).slice(0, 128) : '',
    video_title: meta.videoTitle ? String(meta.videoTitle).slice(0, 200) : '',
    video_fingerprint: String(cyclePayload.video_fingerprint || ''),
    timestamp_utc: String(cyclePayload.timestamp_utc || new Date().toISOString()),
    trigger_source: ['manual', 'repost', 'batch', 'schedule'].includes(meta.triggerSource)
      ? meta.triggerSource
      : 'manual',
    platforms: cyclePayload.platforms || {},
    errors: Array.isArray(cyclePayload.errors) ? cyclePayload.errors.slice(0, 20) : [],
    optimization_insights: Array.isArray(cyclePayload.optimization_insights)
      ? cyclePayload.optimization_insights.slice(0, 30)
      : [],
    next_cycle_recommendations: Array.isArray(cyclePayload.next_cycle_recommendations)
      ? cyclePayload.next_cycle_recommendations.slice(0, 30)
      : [],
    total_views: Math.max(0, Math.round(Number(meta.stats?.total_views || 0))),
    avg_retention: Math.max(0, Math.min(1, Number(meta.stats?.avg_retention || 0))),
    engagement_rate: Math.max(0, Math.min(1000, Number(meta.stats?.engagement_rate || 0))),
    has_errors: Boolean(meta.stats?.has_errors ?? (cyclePayload.errors || []).length > 0),
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, userCol(uid, 'cycles'), cycleId), docData);
    return { id: cycleId, ...docData };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteUserCycle(uid, cycleId) {
  const path = `${userCol(uid, 'cycles')}/${cycleId}`;
  try {
    await deleteDoc(doc(db, userCol(uid, 'cycles'), cycleId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Schedules ---
export async function listUserSchedules(uid) {
  const path = userCol(uid, 'schedules');
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createUserSchedule(uid, schedule) {
  const id = makeId('sch');
  const path = `${userCol(uid, 'schedules')}/${id}`;
  const cadence = ['once', 'hourly', 'daily', 'weekly'].includes(schedule.cadence) ? schedule.cadence : 'daily';
  const intervalMinutes = Math.max(5, Math.min(43200, Math.round(Number(schedule.intervalMinutes) || 1440)));
  const docData = {
    ownerId: uid,
    label: String(schedule.label || '').trim().slice(0, 160),
    videoId: String(schedule.videoId || ''),
    videoTitle: String(schedule.videoTitle || '').trim().slice(0, 200),
    platforms: Array.isArray(schedule.platforms) ? schedule.platforms.slice(0, 5) : ['youtube'],
    cadence,
    intervalMinutes,
    enabled: schedule.enabled !== false,
    nextRunAtMs: Math.max(0, Math.round(Number(schedule.nextRunAtMs) || Date.now() + intervalMinutes * 60000)),
    runCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, userCol(uid, 'schedules'), id), docData);
    return { id, ...docData };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function toggleUserSchedule(uid, scheduleId, enabled) {
  const path = `${userCol(uid, 'schedules')}/${scheduleId}`;
  try {
    await updateDoc(doc(db, userCol(uid, 'schedules'), scheduleId), {
      enabled: Boolean(enabled),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function recordScheduleRun(uid, schedule, cycleId) {
  const path = `${userCol(uid, 'schedules')}/${schedule.id}`;
  const isOnce = schedule.cadence === 'once';
  const nextMs = isOnce ? Date.now() : Date.now() + Number(schedule.intervalMinutes || 60) * 60000;
  try {
    await updateDoc(doc(db, userCol(uid, 'schedules'), schedule.id), {
      lastRunAtMs: Date.now(),
      lastCycleId: String(cycleId || '').slice(0, 64),
      runCount: Number(schedule.runCount || 0) + 1,
      nextRunAtMs: Math.round(nextMs),
      enabled: isOnce ? false : Boolean(schedule.enabled),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteUserSchedule(uid, scheduleId) {
  const path = `${userCol(uid, 'schedules')}/${scheduleId}`;
  try {
    await deleteDoc(doc(db, userCol(uid, 'schedules'), scheduleId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Webhooks & Logs ---
export async function listUserWebhooks(uid) {
  const path = userCol(uid, 'webhooks');
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createUserWebhook(uid, hook) {
  const id = makeId('wh');
  const path = `${userCol(uid, 'webhooks')}/${id}`;
  const secret = String(hook.secretValue || '').trim().slice(0, 256);
  const docData = {
    ownerId: uid,
    label: String(hook.label || '').trim().slice(0, 120),
    url: String(hook.url || '').trim().slice(0, 500),
    events: Array.isArray(hook.events) ? hook.events.slice(0, 4) : ['cycle.completed'],
    enabled: hook.enabled !== false,
    hasSecret: secret.length > 0,
    ...(secret.length > 0 ? { secretValue: secret } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, userCol(uid, 'webhooks'), id), docData);
    return { id, ...docData };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function toggleUserWebhook(uid, webhookId, enabled) {
  const path = `${userCol(uid, 'webhooks')}/${webhookId}`;
  try {
    await updateDoc(doc(db, userCol(uid, 'webhooks'), webhookId), {
      enabled: Boolean(enabled),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteUserWebhook(uid, webhookId) {
  const path = `${userCol(uid, 'webhooks')}/${webhookId}`;
  try {
    await deleteDoc(doc(db, userCol(uid, 'webhooks'), webhookId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listUserWebhookLogs(uid) {
  const path = userCol(uid, 'webhookLogs');
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createUserWebhookLog(uid, entry) {
  const id = makeId('wlog');
  const path = `${userCol(uid, 'webhookLogs')}/${id}`;
  const docData = {
    ownerId: uid,
    webhookId: String(entry.webhookId || ''),
    webhookLabel: String(entry.webhookLabel || '').slice(0, 120),
    event: ['cycle.completed', 'cycle.failed', 'alert.threshold', 'test.ping'].includes(entry.event)
      ? entry.event
      : 'test.ping',
    statusCode: Math.max(0, Math.min(599, Math.round(Number(entry.statusCode) || 0))),
    success: Boolean(entry.success),
    latencyMs: Math.max(0, Math.min(120000, Math.round(Number(entry.latencyMs) || 0))),
    error: String(entry.error || '').slice(0, 300),
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, userCol(uid, 'webhookLogs'), id), docData);
    return { id, ...docData };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// --- Settings / Rules & Fault Modes ---
export async function getUserRulesSettings(uid) {
  const path = `${userCol(uid, 'settings')}/rules`;
  try {
    const snap = await getDoc(doc(db, userCol(uid, 'settings'), 'rules'));
    if (!snap.exists()) {
      return { ...DEFAULT_RULES_SETTINGS, faultModes: { ...DEFAULT_RULES_SETTINGS.faultModes } };
    }
    const data = snap.data();
    return {
      ...DEFAULT_RULES_SETTINGS,
      ...data,
      faultModes: sanitizeFaultModes(data.faultModes),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveUserRulesSettings(uid, rules) {
  const path = `${userCol(uid, 'settings')}/rules`;
  const payload = {
    ownerId: uid,
    breakoutViews: Math.max(1, Math.min(100000000, Math.round(Number(rules.breakoutViews) || 10000))),
    breakoutScore: Math.max(0, Math.min(1000, Number(rules.breakoutScore) || 1)),
    underperformerRatio: Math.max(0.05, Math.min(0.95, Number(rules.underperformerRatio) || 0.5)),
    lowRetentionFloor: Math.max(0.05, Math.min(0.95, Number(rules.lowRetentionFloor) || 0.3)),
    republishViewsThreshold: Math.max(0, Math.min(100000000, Math.round(Number(rules.republishViewsThreshold) || 5000))),
    republishSharesThreshold: Math.max(0, Math.min(10000000, Math.round(Number(rules.republishSharesThreshold) || 100))),
    alertMinViews: Math.max(0, Math.min(100000000, Math.round(Number(rules.alertMinViews) || 500))),
    alertMinRetention: Math.max(0, Math.min(1, Number(rules.alertMinRetention) || 0.25)),
    faultModes: sanitizeFaultModes(rules.faultModes),
    updatedAt: serverTimestamp(),
  };
  try {
    const existing = await getDoc(doc(db, userCol(uid, 'settings'), 'rules'));
    if (existing.exists()) {
      const { ownerId: _ignored, ...updates } = payload;
      await updateDoc(doc(db, userCol(uid, 'settings'), 'rules'), updates);
    } else {
      await setDoc(doc(db, userCol(uid, 'settings'), 'rules'), payload);
    }
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

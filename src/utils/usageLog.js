// src/utils/usageLog.js
//
// Anonymous usage logging. Writes one doc per event to the top-level "usage"
// collection: { tenant, event, ts, sid, admin }. No question text, no names,
// no IP. firestore.rules validates that exact shape (see match /usage/{id}).
//
// Everything here is fire-and-forget: callers never await it, and every
// failure (storage blocked, auth not ready, rules rejection, offline) is
// swallowed so logging can never block or break the page.

import { addDoc, collection, doc, getDoc, serverTimestamp } from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
import { db } from '../firebaseConfig';
import { getTenantId } from '../tenants/registry';

export const USAGE_EVENTS = ['visit', 'ask', 'explain', 'export', 'survey_submit', 'zoom_to'];

// App universityId -> usage tenant. Only these tenants are accepted by the
// rules; anything else (e.g. Cherokee) is skipped client-side.
const USAGE_TENANT_BY_UNIVERSITY = {
  hastings: 'hastings',
  'sarpy-county': 'sarpy'
};

// Usage tenant -> universityId whose roles doc governs admin status.
export const UNIVERSITY_BY_USAGE_TENANT = {
  hastings: 'hastings',
  sarpy: 'sarpy-county'
};

export function usageTenantFor(universityId) {
  return USAGE_TENANT_BY_UNIVERSITY[getTenantId(String(universityId || '').trim().toLowerCase())] || null;
}

const SID_KEY = 'mf_usage_sid';
const VISIT_KEY_PREFIX = 'mf_usage_visit_day_';

function getSid() {
  try {
    let sid = window.localStorage.getItem(SID_KEY);
    if (!sid || sid.length >= 40) {
      sid = (window.crypto?.randomUUID?.() || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`)
        .replace(/-/g, '')
        .slice(0, 32);
      window.localStorage.setItem(SID_KEY, sid);
    }
    return sid;
  } catch {
    return null;
  }
}

function localDayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// C&E admin = global admin claim, or an `admin` role on this tenant.
// Cached per uid+university so repeat events don't re-read the roles doc.
const adminCache = new Map();
async function resolveAdmin(universityId) {
  try {
    const auth = getAuth();
    if (typeof auth.authStateReady === 'function') await auth.authStateReady();
    const user = auth.currentUser;
    if (!user) return false;
    const cacheKey = `${user.uid}|${universityId}`;
    if (!adminCache.has(cacheKey)) {
      adminCache.set(cacheKey, (async () => {
        try {
          const token = await user.getIdTokenResult();
          if (token?.claims?.admin === true) return true;
        } catch {}
        try {
          const snap = await getDoc(doc(db, 'universities', universityId, 'roles', user.uid));
          return snap.exists() && snap.data()?.role === 'admin';
        } catch {
          return false;
        }
      })());
    }
    return await adminCache.get(cacheKey);
  } catch {
    return false;
  }
}

async function writeUsage(universityId, event) {
  const tenant = usageTenantFor(universityId);
  if (!tenant || !USAGE_EVENTS.includes(event)) return;
  const sid = getSid();
  if (!sid) return;
  const admin = await resolveAdmin(UNIVERSITY_BY_USAGE_TENANT[tenant]);
  await addDoc(collection(db, 'usage'), {
    tenant,
    event,
    ts: serverTimestamp(),
    sid,
    admin: admin === true
  });
}

// Fire-and-forget event log. Never throws, never returns a rejected promise.
export function logUsage(universityId, event) {
  try {
    writeUsage(universityId, event).catch(() => {});
  } catch {}
}

// "visit" at most once per sid per tenant per local calendar day.
export function logUsageVisit(universityId) {
  try {
    const tenant = usageTenantFor(universityId);
    if (!tenant) return;
    if (!getSid()) return;
    const key = `${VISIT_KEY_PREFIX}${tenant}`;
    const today = localDayKey();
    if (window.localStorage.getItem(key) === today) return;
    window.localStorage.setItem(key, today);
    logUsage(universityId, 'visit');
  } catch {}
}

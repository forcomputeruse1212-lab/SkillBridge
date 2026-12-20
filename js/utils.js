/**
 * Shared validation constants synchronized with firebase-blueprint.json
 * and firestore.rules, plus safe DOM/formatting helpers.
 */

export const LIMITS = {
  NAME_MIN: 2,
  NAME_MAX: 100,
  EMAIL_MAX: 150,
  COLLEGE_MAX: 160,
  BIO_MAX: 500,
  TARGET_ROLE_MAX: 120,
  SKILLS_MAX: 40,
  SAVED_INTERNSHIPS_MAX: 30,
  ROADMAP_STEPS_MAX: 80,
  URL_MAX: 300,
  ID_MAX: 64,
};

export const VALID_BRANCHES = ['CSE', 'IT', 'ECE', 'EEE', 'MECH', 'OTHER'];
export const VALID_YEARS = ['1st Year', '2nd Year', '3rd Year', '4th Year'];
export const VALID_TRACKS = [
  'Software',
  'Data & AI',
  'Cloud & DevOps',
  'Embedded & IoT',
  'VLSI & Electronics',
  'Cybersecurity',
  'Mobile',
  'QA & Testing',
];
export const VALID_MODES = ['Remote', 'Hybrid', 'On-site'];
export const VALID_SKILL_CATEGORIES = [
  'Programming',
  'Web & Full-Stack',
  'Data & AI',
  'Cloud & DevOps',
  'Core CS',
  'ECE & Hardware',
  'Embedded & IoT',
  'Security & Testing',
  'Tools & Soft Skills',
];
export const VALID_DIFFICULTIES = ['Beginner', 'Intermediate', 'Advanced'];

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function safeUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (trimmed === '') return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
    return '';
  } catch {
    return '';
  }
}

export function slugifyId(input) {
  const clean = String(input ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, LIMITS.ID_MAX);
  return clean || `item-${Date.now()}`;
}

export function isValidId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

export function getInitials(name, email) {
  const source = (name || email || 'SB').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function formatDateShort(isoOrTimestamp) {
  if (!isoOrTimestamp) return 'Never';
  let date = null;
  if (typeof isoOrTimestamp === 'string') {
    date = new Date(isoOrTimestamp);
  } else if (typeof isoOrTimestamp?.toDate === 'function') {
    date = isoOrTimestamp.toDate();
  } else if (isoOrTimestamp instanceof Date) {
    date = isoOrTimestamp;
  }
  if (!date || Number.isNaN(date.getTime())) return 'Never';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function sanitizeStringList(list, maxItems) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const result = [];
  for (const item of list) {
    const clean = String(item ?? '').trim().slice(0, 80);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
      if (result.length >= maxItems) break;
    }
  }
  return result;
}

export function sanitizeStudentPayload(draft, uid, email) {
  const safeName = String(draft.name ?? '').trim().slice(0, LIMITS.NAME_MAX);
  const safeEmail = String(email || draft.email || '').trim().slice(0, LIMITS.EMAIL_MAX);
  const safeBranch = VALID_BRANCHES.includes(draft.branch) ? draft.branch : 'CSE';
  const safeYear = VALID_YEARS.includes(draft.year) ? draft.year : '3rd Year';
  const numCgpa = Number(draft.cgpa);
  const safeCgpa = Number.isFinite(numCgpa) ? Math.min(10, Math.max(0, Number(numCgpa.toFixed(2)))) : 0;

  return {
    uid: String(uid).slice(0, 128),
    name: safeName.length >= LIMITS.NAME_MIN ? safeName : 'Student',
    email: safeEmail,
    branch: safeBranch,
    year: safeYear,
    college: String(draft.college ?? '').trim().slice(0, LIMITS.COLLEGE_MAX),
    cgpa: safeCgpa,
    bio: String(draft.bio ?? '').trim().slice(0, LIMITS.BIO_MAX),
    targetRole: String(draft.targetRole ?? '').trim().slice(0, LIMITS.TARGET_ROLE_MAX),
    skills: sanitizeStringList(draft.skills, LIMITS.SKILLS_MAX),
    savedInternships: sanitizeStringList(draft.savedInternships, LIMITS.SAVED_INTERNSHIPS_MAX),
    completedRoadmapSteps: sanitizeStringList(draft.completedRoadmapSteps, LIMITS.ROADMAP_STEPS_MAX),
    role: 'student',
    ...(draft.sheetSyncedAt ? { sheetSyncedAt: String(draft.sheetSyncedAt).slice(0, 40) } : {}),
  };
}

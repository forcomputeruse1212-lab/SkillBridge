/**
 * Firestore Database Layer for SkillBridge.
 * Strictly follows firestore.rules invariants and quota-efficient bounded reads.
 */

import {
  getFirebaseServices,
  handleFirestoreError,
  OperationType,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  limit,
  serverTimestamp,
  writeBatch,
} from './firebase.js';
import { DEFAULT_INTERNSHIPS, DEFAULT_SKILLS } from './data/catalog.js';
import {
  isValidId,
  sanitizeStudentPayload,
  sanitizeStringList,
  safeUrl,
  slugifyId,
  VALID_BRANCHES,
  VALID_DIFFICULTIES,
  VALID_MODES,
  VALID_SKILL_CATEGORIES,
  VALID_TRACKS,
} from './utils.js';

const BOOTSTRAPPED_ADMIN_EMAIL = 'forcomputeruse1212@gmail.com';

export async function checkIsAdmin(user) {
  if (!user || !user.emailVerified) return false;
  if (user.email && user.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
    return true;
  }

  const { db, isConfigured } = getFirebaseServices();
  if (!isConfigured || !db) return false;
  if (!isValidId(user.uid)) return false;

  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists() && snap.data()?.role === 'admin';
  } catch {
    return false;
  }
}

export async function fetchStudentProfile(uid) {
  const { db, isConfigured } = getFirebaseServices();
  if (!isConfigured || !db || !isValidId(uid)) return null;
  const path = `students/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'students', uid));
    return snap.exists() ? snap.data() : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function upsertStudentProfile(user, draft) {
  const { db, isConfigured } = getFirebaseServices();
  if (!isConfigured || !db || !user?.uid) {
    throw new Error('Sign in with Firebase to save your profile.');
  }
  const path = `students/${user.uid}`;
  const ref = doc(db, 'students', user.uid);
  const sanitized = sanitizeStudentPayload(draft, user.uid, user.email || '');

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      // Only update allowed mutable fields per firestore.rules
      const updatePayload = {
        name: sanitized.name,
        branch: sanitized.branch,
        year: sanitized.year,
        college: sanitized.college,
        cgpa: sanitized.cgpa,
        bio: sanitized.bio,
        targetRole: sanitized.targetRole,
        skills: sanitized.skills,
        savedInternships: sanitized.savedInternships,
        completedRoadmapSteps: sanitized.completedRoadmapSteps,
        updatedAt: serverTimestamp(),
      };
      if (sanitized.sheetSyncedAt) {
        updatePayload.sheetSyncedAt = sanitized.sheetSyncedAt;
      }
      await updateDoc(ref, updatePayload);
    }
    const fresh = await getDoc(ref);
    return fresh.exists() ? fresh.data() : sanitized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateStudentSheetSync(uid, isoTimestamp) {
  const { db, isConfigured } = getFirebaseServices();
  if (!isConfigured || !db || !isValidId(uid)) return;
  const path = `students/${uid}`;
  try {
    await updateDoc(doc(db, 'students', uid), {
      sheetSyncedAt: String(isoTimestamp).slice(0, 40),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteStudentProfile(uid) {
  const { db, isConfigured } = getFirebaseServices();
  if (!isConfigured || !db || !isValidId(uid)) return;
  const path = `students/${uid}`;
  try {
    await deleteDoc(doc(db, 'students', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchAllStudents() {
  const { db, isConfigured } = getFirebaseServices();
  if (!isConfigured || !db) return [];
  const path = 'students';
  try {
    const q = query(collection(db, 'students'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...d.data(), uid: d.id }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchCatalog() {
  const { db, isConfigured } = getFirebaseServices();
  if (!isConfigured || !db) {
    return {
      skills: DEFAULT_SKILLS,
      internships: DEFAULT_INTERNSHIPS,
      source: 'default',
    };
  }

  try {
    const [skillsSnap, internshipsSnap] = await Promise.all([
      getDocs(query(collection(db, 'skills'), limit(150))),
      getDocs(query(collection(db, 'internships'), limit(100))),
    ]);

    const skills = skillsSnap.empty
      ? DEFAULT_SKILLS
      : skillsSnap.docs.map((d) => ({ ...d.data(), id: d.id }));

    const internships = internshipsSnap.empty
      ? DEFAULT_INTERNSHIPS
      : internshipsSnap.docs.map((d) => ({ ...d.data(), id: d.id }));

    return {
      skills,
      internships,
      source: skillsSnap.empty && internshipsSnap.empty ? 'default' : 'firestore',
      skillsInDb: skillsSnap.size,
      internshipsInDb: internshipsSnap.size,
    };
  } catch (err) {
    console.warn('Falling back to default bundled catalog:', err);
    return {
      skills: DEFAULT_SKILLS,
      internships: DEFAULT_INTERNSHIPS,
      source: 'default',
    };
  }
}

function sanitizeInternshipPayload(input, id) {
  const branches = sanitizeStringList(input.branches, 6).filter((b) => VALID_BRANCHES.includes(b));
  const reqSkills = sanitizeStringList(input.requiredSkills, 20);
  const prefSkills = sanitizeStringList(input.preferredSkills, 15);
  return {
    id,
    title: String(input.title ?? '').trim().slice(0, 120),
    company: String(input.company ?? '').trim().slice(0, 100),
    track: VALID_TRACKS.includes(input.track) ? input.track : 'Software',
    branches: branches.length ? branches : ['CSE', 'IT'],
    mode: VALID_MODES.includes(input.mode) ? input.mode : 'Remote',
    location: String(input.location ?? 'Remote').trim().slice(0, 100),
    duration: String(input.duration ?? '3 months').trim().slice(0, 40),
    stipend: String(input.stipend ?? '').trim().slice(0, 60),
    description: String(input.description ?? '').trim().slice(0, 800),
    requiredSkills: reqSkills.length ? reqSkills : ['git'],
    preferredSkills: prefSkills,
    applyUrl: safeUrl(input.applyUrl).slice(0, 300),
    isActive: Boolean(input.isActive !== false),
  };
}

function sanitizeSkillPayload(input, id) {
  const hrs = Number(input.estHours);
  return {
    id,
    name: String(input.name ?? '').trim().slice(0, 80),
    category: VALID_SKILL_CATEGORIES.includes(input.category) ? input.category : 'Programming',
    difficulty: VALID_DIFFICULTIES.includes(input.difficulty) ? input.difficulty : 'Beginner',
    estHours: Number.isFinite(hrs) ? Math.min(300, Math.max(1, Math.round(hrs))) : 16,
    resourceTitle: String(input.resourceTitle ?? '').trim().slice(0, 140),
    resourceUrl: safeUrl(input.resourceUrl).slice(0, 300),
    description: String(input.description ?? '').trim().slice(0, 300),
  };
}

export async function saveInternship(input, isEdit = false) {
  const { db, isConfigured } = getFirebaseServices();
  if (!isConfigured || !db) throw new Error('Firebase is not configured.');
  const id = isEdit && isValidId(input.id) ? input.id : slugifyId(`${input.title}-${input.company}`);
  const path = `internships/${id}`;
  const ref = doc(db, 'internships', id);
  const clean = sanitizeInternshipPayload(input, id);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ...clean,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const { id: _ignore, ...mutable } = clean;
      await updateDoc(ref, {
        ...mutable,
        updatedAt: serverTimestamp(),
      });
    }
    return clean;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeInternship(id) {
  const { db, isConfigured } = getFirebaseServices();
  if (!isConfigured || !db || !isValidId(id)) return;
  const path = `internships/${id}`;
  try {
    await deleteDoc(doc(db, 'internships', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveSkillOption(input, isEdit = false) {
  const { db, isConfigured } = getFirebaseServices();
  if (!isConfigured || !db) throw new Error('Firebase is not configured.');
  const id = isEdit && isValidId(input.id) ? input.id : slugifyId(input.name);
  const path = `skills/${id}`;
  const ref = doc(db, 'skills', id);
  const clean = sanitizeSkillPayload(input, id);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ...clean,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const { id: _ignore, ...mutable } = clean;
      await updateDoc(ref, {
        ...mutable,
        updatedAt: serverTimestamp(),
      });
    }
    return clean;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeSkillOption(id) {
  const { db, isConfigured } = getFirebaseServices();
  if (!isConfigured || !db || !isValidId(id)) return;
  const path = `skills/${id}`;
  try {
    await deleteDoc(doc(db, 'skills', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Explicit admin-triggered seeding of the default B.Tech/IT/ECE catalog.
 * Writes in safe chunks using serverTimestamp().
 */
export async function seedDefaultCatalog() {
  const { db, isConfigured } = getFirebaseServices();
  if (!isConfigured || !db) throw new Error('Firebase is not configured.');

  const batch = writeBatch(db);
  for (const skill of DEFAULT_SKILLS) {
    const clean = sanitizeSkillPayload(skill, skill.id);
    batch.set(doc(db, 'skills', clean.id), {
      ...clean,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  for (const intern of DEFAULT_INTERNSHIPS) {
    const clean = sanitizeInternshipPayload(intern, intern.id);
    batch.set(doc(db, 'internships', clean.id), {
      ...clean,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return { skillsCount: DEFAULT_SKILLS.length, internshipsCount: DEFAULT_INTERNSHIPS.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'skills,internships');
  }
}

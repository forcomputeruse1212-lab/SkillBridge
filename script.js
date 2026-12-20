/**
 * SkillBridge – Main SPA Controller (Vanilla ES6 Modules, Hash Routing)
 * Routes: #home, #login, #register, #skills, #internships, #analysis, #roadmap, #admin, #privacy
 */

import { APP_CONFIG } from './config.js';
import { initFirebase, getFirebaseServices } from './js/firebase.js';
import {
  formatAuthError,
  loginWithEmail,
  loginWithGoogle,
  logoutUser,
  registerWithEmail,
  requestPasswordReset,
  resendVerificationEmail,
  subscribeAuth,
} from './js/auth.js';
import {
  checkIsAdmin,
  deleteStudentProfile,
  fetchCatalog,
  fetchStudentProfile,
  updateStudentSheetSync,
  upsertStudentProfile,
} from './js/db.js';
import {
  analyzeInternshipMatch,
  buildSkillMap,
  generateLearningRoadmap,
  getSkillDisplayName,
  rankInternships,
} from './js/matcher.js';
import { syncStudentToSheet } from './js/sheets.js';
import {
  downloadJson,
  exportRoadmapCsv,
  exportSkillsCsv,
  exportStudentReportExcel,
} from './js/export.js';
import { bindAdminEvents, loadAndRenderAdmin, renderAdminCharts } from './js/admin.js';
import {
  escapeHtml,
  formatDateShort,
  getInitials,
  LIMITS,
  safeUrl,
  VALID_SKILL_CATEGORIES,
} from './js/utils.js';

const ROUTES = ['home', 'login', 'register', 'skills', 'internships', 'analysis', 'roadmap', 'admin', 'privacy'];
const GUEST_DRAFT_KEY = 'skillbridge_guest_profile';

const state = {
  route: 'home',
  user: null,
  isAdmin: false,
  authReady: false,
  profile: createEmptyProfile(),
  skills: [],
  internships: [],
  selectedInternshipId: '',
  activeSkillCategory: 'All',
  savedOnlyFilter: false,
  rankedMatches: [],
};

function createEmptyProfile() {
  return {
    uid: '',
    name: '',
    email: '',
    branch: 'CSE',
    year: '3rd Year',
    college: '',
    cgpa: 8.0,
    bio: '',
    targetRole: '',
    skills: [],
    savedInternships: [],
    completedRoadmapSteps: [],
    role: 'student',
    sheetSyncedAt: '',
  };
}

function loadGuestDraft() {
  try {
    const raw = localStorage.getItem(GUEST_DRAFT_KEY);
    if (!raw) return createEmptyProfile();
    const parsed = JSON.parse(raw);
    return { ...createEmptyProfile(), ...parsed };
  } catch {
    return createEmptyProfile();
  }
}

function saveGuestDraft(profile) {
  try {
    localStorage.setItem(GUEST_DRAFT_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

/* ---------- UI Helpers (Toasts, Alerts, Modal, Theme) ---------- */
function toast(message, type = 'info') {
  const region = document.getElementById('toast-region');
  if (!region) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = String(message);
  region.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    setTimeout(() => el.remove(), 180);
  }, 3600);
}

function showGlobalAlert(html, tone = 'info') {
  const banner = document.getElementById('global-alert');
  if (!banner) return;
  banner.className = `alert-banner ${tone}`;
  banner.innerHTML = html;
}

function hideGlobalAlert() {
  const banner = document.getElementById('global-alert');
  if (!banner) return;
  banner.classList.add('hidden');
  banner.innerHTML = '';
}

function openModal(title, bodyHtml) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = bodyHtml;
  document.getElementById('modal-backdrop').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  document.getElementById('modal-backdrop').classList.add('hidden');
  document.getElementById('modal-body').innerHTML = '';
  document.body.style.overflow = '';
}

function openConfirmModal(title, message, onConfirm) {
  openModal(
    title,
    `<p class="card-text" style="margin-bottom:20px;">${escapeHtml(message)}</p>
     <div style="display:flex;justify-content:flex-end;gap:10px;">
       <button type="button" class="btn btn-outline" id="confirm-cancel-btn">Cancel</button>
       <button type="button" class="btn btn-primary" id="confirm-ok-btn">Confirm</button>
     </div>`
  );
  document.getElementById('confirm-cancel-btn')?.addEventListener('click', closeModal);
  document.getElementById('confirm-ok-btn')?.addEventListener('click', async () => {
    closeModal();
    try {
      await onConfirm();
    } catch (err) {
      toast(err.message || 'Action failed.', 'error');
    }
  });
}

function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  document.documentElement.classList.toggle('dark', next === 'dark');
  try {
    localStorage.setItem(APP_CONFIG.themeStorageKey, next);
  } catch {}
  if (state.route === 'admin' && state.isAdmin) {
    renderAdminCharts(state.internships, state.skills);
  }
}

/* ---------- Routing (Hash SPA with native Back/Forward) ---------- */
function getRouteFromHash() {
  const raw = window.location.hash.replace(/^#/, '').split('?')[0].trim().toLowerCase();
  return ROUTES.includes(raw) ? raw : 'home';
}

function navigate(route) {
  const target = ROUTES.includes(route) ? route : 'home';
  if (window.location.hash !== `#${target}`) {
    window.location.hash = `#${target}`;
  } else {
    applyRoute(target);
  }
}

function closeMobileDrawer() {
  document.getElementById('mobile-drawer')?.classList.add('hidden');
  document.getElementById('mobile-menu-btn')?.setAttribute('aria-expanded', 'false');
}

function applyRoute(route) {
  state.route = route;
  closeMobileDrawer();
  document.getElementById('user-dropdown')?.classList.add('hidden');

  document.querySelectorAll('.page-section').forEach((sec) => {
    const active = sec.id === `page-${route}`;
    sec.classList.toggle('hidden', !active);
    if (active && sec.dataset.title) {
      document.title = sec.dataset.title;
    }
  });

  document.querySelectorAll('.nav-link, .mobile-nav-link').forEach((link) => {
    link.classList.toggle('active', link.dataset.route === route);
  });

  window.scrollTo({ top: 0, behavior: 'auto' });
  recomputeMatches();

  if (route === 'skills') renderSkillsPage();
  if (route === 'internships') renderInternshipsPage();
  if (route === 'analysis') renderAnalysisPage();
  if (route === 'roadmap') renderRoadmapPage();
  if (route === 'admin') {
    loadAndRenderAdmin(getAdminContext());
  }
}

function recomputeMatches() {
  const skillMap = buildSkillMap(state.skills);
  state.rankedMatches = rankInternships(
    state.profile.skills || [],
    state.internships,
    skillMap,
    state.profile.branch
  );
  if (
    !state.selectedInternshipId ||
    !state.internships.some((i) => i.id === state.selectedInternshipId)
  ) {
    const saved = (() => {
      try {
        return localStorage.getItem(APP_CONFIG.selectedInternshipStorageKey);
      } catch {
        return '';
      }
    })();
    if (saved && state.internships.some((i) => i.id === saved)) {
      state.selectedInternshipId = saved;
    } else {
      state.selectedInternshipId = state.rankedMatches[0]?.internship?.id || state.internships[0]?.id || '';
    }
  }
}

function setSelectedInternship(id) {
  state.selectedInternshipId = id;
  try {
    localStorage.setItem(APP_CONFIG.selectedInternshipStorageKey, id);
  } catch {}
}

/* ---------- Header & Auth State UI ---------- */
function renderHeaderAuth() {
  const signInBtn = document.getElementById('header-auth-btn');
  const userMenu = document.getElementById('header-user-menu');
  const navAdmin = document.getElementById('nav-admin-link');
  const dropAdmin = document.getElementById('dropdown-admin-link');
  const mobileAdmin = document.getElementById('mobile-admin-link');
  const mobileLogin = document.getElementById('mobile-login-btn');
  const mobileLogout = document.getElementById('mobile-logout-btn');
  const privacyDelete = document.getElementById('privacy-delete-account-btn');
  const guestNote = document.getElementById('skills-guest-note');
  const footerAdmin = document.getElementById('footer-admin-link');

  if (state.user) {
    signInBtn?.classList.add('hidden');
    userMenu?.classList.remove('hidden');
    mobileLogin?.classList.add('hidden');
    mobileLogout?.classList.remove('hidden');
    privacyDelete?.classList.remove('hidden');
    guestNote?.classList.add('hidden');

    const name = state.profile.name || state.user.displayName || state.user.email || 'Student';
    document.getElementById('user-initials').textContent = getInitials(name, state.user.email);
    document.getElementById('user-display-name').textContent = name.split(' ')[0];
    document.getElementById('dropdown-user-name').textContent = name;
    document.getElementById('dropdown-user-email').textContent = state.user.email || '';
  } else {
    signInBtn?.classList.remove('hidden');
    userMenu?.classList.add('hidden');
    mobileLogin?.classList.remove('hidden');
    mobileLogout?.classList.add('hidden');
    privacyDelete?.classList.add('hidden');
    guestNote?.classList.remove('hidden');
  }

  navAdmin?.classList.toggle('hidden', !state.isAdmin);
  dropAdmin?.classList.toggle('hidden', !state.isAdmin);
  mobileAdmin?.classList.toggle('hidden', !state.isAdmin);
  footerAdmin?.classList.toggle('hidden', !state.isAdmin);
}

function renderHomeStats() {
  const iEl = document.getElementById('home-stat-internships');
  const sEl = document.getElementById('home-stat-skills');
  if (iEl) iEl.textContent = String(state.internships.filter((i) => i.isActive !== false).length);
  if (sEl) sEl.textContent = String(state.skills.length);
}

/* ---------- 4. Skills & Profile Page ---------- */
function renderSkillsPage() {
  document.getElementById('prof-name').value = state.profile.name || '';
  document.getElementById('prof-branch').value = state.profile.branch || 'CSE';
  document.getElementById('prof-year').value = state.profile.year || '3rd Year';
  document.getElementById('prof-college').value = state.profile.college || '';
  document.getElementById('prof-cgpa').value = state.profile.cgpa ?? 8.0;
  document.getElementById('prof-target-role').value = state.profile.targetRole || '';
  document.getElementById('prof-bio').value = state.profile.bio || '';
  updateSelectedSkillCount();

  const syncLine = document.getElementById('profile-sync-status');
  if (syncLine) {
    syncLine.textContent = state.profile.sheetSyncedAt
      ? `Last synced to Google Sheet: ${formatDateShort(state.profile.sheetSyncedAt)}`
      : 'Not yet synced to Google Sheets';
  }

  renderSkillCategoryTabs();
  renderSkillOptionsGrid();
}

function updateSelectedSkillCount() {
  const el = document.getElementById('prof-selected-count');
  if (el) el.value = `${(state.profile.skills || []).length} / ${LIMITS.SKILLS_MAX}`;
}

function renderSkillCategoryTabs() {
  const container = document.getElementById('skill-category-tabs');
  if (!container) return;
  const presentCats = ['All', ...VALID_SKILL_CATEGORIES.filter((cat) => state.skills.some((s) => s.category === cat))];

  container.innerHTML = presentCats
    .map(
      (cat) => `
      <button type="button" class="seg-tab ${state.activeSkillCategory === cat ? 'active' : ''}" data-skill-cat="${escapeHtml(cat)}">
        ${escapeHtml(cat)}
      </button>`
    )
    .join('');

  container.querySelectorAll('[data-skill-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeSkillCategory = btn.dataset.skillCat;
      renderSkillCategoryTabs();
      renderSkillOptionsGrid();
    });
  });
}

function renderSkillOptionsGrid() {
  const container = document.getElementById('skills-grid-container');
  if (!container) return;
  const queryText = (document.getElementById('skill-search-input')?.value || '').trim().toLowerCase();
  const selectedSet = new Set(state.profile.skills || []);

  const filtered = state.skills.filter((s) => {
    if (state.activeSkillCategory !== 'All' && s.category !== state.activeSkillCategory) return false;
    if (!queryText) return true;
    return `${s.name} ${s.category} ${s.description || ''}`.toLowerCase().includes(queryText);
  });

  if (!filtered.length) {
    container.innerHTML = `<div class="card empty-state-card"><p class="card-text">No skills match your search.</p></div>`;
    return;
  }

  const grouped = new Map();
  for (const s of filtered) {
    if (!grouped.has(s.category)) grouped.set(s.category, []);
    grouped.get(s.category).push(s);
  }

  container.innerHTML = [...grouped.entries()]
    .map(([category, items]) => {
      const selectedInGroup = items.filter((i) => selectedSet.has(i.id)).length;
      return `
        <div class="card">
          <div class="card-body">
            <div class="skill-group-header">
              <h2 class="skill-group-title">${escapeHtml(category)}</h2>
              <span class="skill-group-count tabular-nums">${selectedInGroup} / ${items.length} selected</span>
            </div>
            <div class="skill-options-grid">
              ${items
                .map((s) => {
                  const pressed = selectedSet.has(s.id);
                  return `
                  <button type="button" class="skill-toggle-btn" data-toggle-skill="${escapeHtml(s.id)}" aria-pressed="${pressed}">
                    <span class="skill-toggle-meta">
                      <span class="skill-toggle-name">${escapeHtml(s.name)}</span>
                      <span class="skill-toggle-sub">${escapeHtml(s.difficulty)} · ${Number(s.estHours)}h</span>
                    </span>
                    <span class="skill-check" aria-hidden="true">${pressed ? '✓' : ''}</span>
                  </button>`;
                })
                .join('')}
            </div>
          </div>
        </div>`;
    })
    .join('');

  container.querySelectorAll('[data-toggle-skill]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.toggleSkill;
      const list = new Set(state.profile.skills || []);
      if (list.has(id)) {
        list.delete(id);
      } else {
        if (list.size >= LIMITS.SKILLS_MAX) {
          toast(`You can select up to ${LIMITS.SKILLS_MAX} skills.`, 'warning');
          return;
        }
        list.add(id);
      }
      state.profile.skills = [...list];
      updateSelectedSkillCount();
      renderSkillOptionsGrid();
      recomputeMatches();
      if (!state.user) saveGuestDraft(state.profile);
    });
  });
}

async function handleSaveProfile(e) {
  if (e) e.preventDefault();
  const draft = {
    ...state.profile,
    name: document.getElementById('prof-name').value.trim(),
    branch: document.getElementById('prof-branch').value,
    year: document.getElementById('prof-year').value,
    college: document.getElementById('prof-college').value.trim(),
    cgpa: Number(document.getElementById('prof-cgpa').value),
    targetRole: document.getElementById('prof-target-role').value.trim(),
    bio: document.getElementById('prof-bio').value.trim(),
  };

  if (draft.name.length < 2) {
    toast('Please enter your full name (at least 2 characters).', 'warning');
    return;
  }

  state.profile = draft;
  recomputeMatches();

  if (!state.user) {
    saveGuestDraft(state.profile);
    toast('Saved locally in preview mode. Sign in to sync with Cloud Firestore.', 'info');
    return;
  }

  if (!state.user.emailVerified) {
    toast('Please verify your email address before saving to Cloud Firestore.', 'warning');
    return;
  }

  const saveBtn = document.getElementById('save-profile-btn');
  const topBtn = document.getElementById('save-profile-top-btn');
  if (saveBtn) saveBtn.disabled = true;
  if (topBtn) topBtn.disabled = true;

  try {
    state.profile = await upsertStudentProfile(state.user, draft);
    renderHeaderAuth();
    toast('Profile and skills saved to your account.', 'success');
  } catch (err) {
    toast(err.message || 'Could not save profile.', 'error');
  } finally {
    if (saveBtn) saveBtn.disabled = false;
    if (topBtn) topBtn.disabled = false;
  }
}

/* ---------- 5. Internships Page ---------- */
function renderInternshipsPage() {
  const grid = document.getElementById('internships-grid');
  const countEl = document.getElementById('intern-results-count');
  if (!grid) return;

  const skillMap = buildSkillMap(state.skills);
  const search = (document.getElementById('intern-search-input')?.value || '').trim().toLowerCase();
  const track = document.getElementById('intern-track-filter')?.value || 'ALL';
  const branch = document.getElementById('intern-branch-filter')?.value || 'ALL';
  const mode = document.getElementById('intern-mode-filter')?.value || 'ALL';
  const savedSet = new Set(state.profile.savedInternships || []);

  const filtered = state.rankedMatches.filter((m) => {
    const i = m.internship;
    if (state.savedOnlyFilter && !savedSet.has(i.id)) return false;
    if (track !== 'ALL' && i.track !== track) return false;
    if (branch !== 'ALL' && !(i.branches || []).includes(branch)) return false;
    if (mode !== 'ALL' && i.mode !== mode) return false;
    if (search) {
      const skillNames = [...(i.requiredSkills || []), ...(i.preferredSkills || [])]
        .map((id) => getSkillDisplayName(id, skillMap))
        .join(' ');
      const hay = `${i.title} ${i.company} ${i.track} ${i.location} ${skillNames}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  if (countEl) {
    countEl.textContent = `${filtered.length} internship${filtered.length === 1 ? '' : 's'} shown`;
  }

  if (!filtered.length) {
    grid.innerHTML = `<div class="card empty-state-card" style="grid-column:1 / -1;"><p class="card-title">No matching internships found</p><p class="card-text">Try adjusting your track, branch, or search filters.</p></div>`;
    return;
  }

  grid.innerHTML = filtered
    .map((m) => {
      const i = m.internship;
      const isSaved = savedSet.has(i.id);
      const missingText = m.missingRequired.length
        ? `Missing core: ${m.missingRequired.slice(0, 3).map((id) => getSkillDisplayName(id, skillMap)).join(', ')}${m.missingRequired.length > 3 ? ` +${m.missingRequired.length - 3}` : ''}`
        : 'All core required skills matched';

      return `
        <article class="card intern-card">
          <div class="intern-card-top">
            <div>
              <p class="intern-company">${escapeHtml(i.company)}</p>
              <h2 class="intern-title">${escapeHtml(i.title)}</h2>
            </div>
            <div class="intern-score-block">
              <span class="intern-score-num tabular-nums tone-${m.tone}">${m.score}%</span>
              <span class="intern-score-label">${escapeHtml(m.tier)}</span>
            </div>
          </div>

          <div class="intern-meta-line">
            <span>${escapeHtml(i.track)}</span>
            <span aria-hidden="true">·</span>
            <span>${escapeHtml(i.mode)}</span>
            <span aria-hidden="true">·</span>
            <span>${escapeHtml(i.duration)}</span>
            ${i.stipend ? `<span aria-hidden="true">·</span><span>${escapeHtml(i.stipend)}</span>` : ''}
          </div>

          <p class="intern-desc">${escapeHtml(i.description)}</p>

          <div>
            <div class="progress-track">
              <div class="progress-fill ${m.tone}" style="width:${m.score}%;"></div>
            </div>
            <div class="intern-gap-line" style="margin-top:7px;">${escapeHtml(missingText)}</div>
          </div>

          <div class="intern-card-actions">
            <button type="button" class="btn btn-outline btn-sm ${isSaved ? 'active-filter' : ''}" data-save-intern="${escapeHtml(i.id)}">
              ${isSaved ? 'Saved' : 'Save role'}
            </button>
            <button type="button" class="btn btn-primary btn-sm" data-analyze-intern="${escapeHtml(i.id)}">
              Analyze gap →
            </button>
          </div>
        </article>`;
    })
    .join('');

  grid.querySelectorAll('[data-save-intern]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.saveIntern;
      const set = new Set(state.profile.savedInternships || []);
      if (set.has(id)) {
        set.delete(id);
      } else {
        if (set.size >= LIMITS.SAVED_INTERNSHIPS_MAX) {
          toast(`You can save up to ${LIMITS.SAVED_INTERNSHIPS_MAX} internships.`, 'warning');
          return;
        }
        set.add(id);
      }
      state.profile.savedInternships = [...set];
      renderInternshipsPage();
      if (state.user && state.user.emailVerified) {
        try {
          state.profile = await upsertStudentProfile(state.user, state.profile);
        } catch {
          toast('Could not sync bookmark right now.', 'warning');
        }
      } else {
        saveGuestDraft(state.profile);
      }
    });
  });

  grid.querySelectorAll('[data-analyze-intern]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setSelectedInternship(btn.dataset.analyzeIntern);
      navigate('analysis');
    });
  });
}

/* ---------- 6. Skill-Gap Analysis Page ---------- */
function populateInternshipSelect(selectEl) {
  if (!selectEl) return;
  selectEl.innerHTML = state.rankedMatches
    .map(
      (m) =>
        `<option value="${escapeHtml(m.internship.id)}" ${m.internship.id === state.selectedInternshipId ? 'selected' : ''}>
          ${escapeHtml(m.internship.title)} — ${escapeHtml(m.internship.company)} (${m.score}%)
        </option>`
    )
    .join('');
}

function renderAnalysisPage() {
  const selectEl = document.getElementById('analysis-internship-select');
  const container = document.getElementById('analysis-content');
  if (!container) return;

  populateInternshipSelect(selectEl);
  const skillMap = buildSkillMap(state.skills);
  const internship = state.internships.find((i) => i.id === state.selectedInternshipId) || state.rankedMatches[0]?.internship;

  if (!internship) {
    container.innerHTML = `<div class="card empty-state-card"><p class="card-text">No internships available to analyze yet.</p></div>`;
    return;
  }

  const m = analyzeInternshipMatch(state.profile.skills || [], internship, skillMap, state.profile.branch);
  const r = 60;
  const circ = 2 * Math.PI * r;
  const offset = circ - (m.score / 100) * circ;
  const applyHref = safeUrl(internship.applyUrl);

  const renderRow = (id, matched) => {
    const info = skillMap.get(id);
    const name = info?.name || id;
    const sub = info ? `${info.category} · ${info.difficulty} · ${info.estHours}h` : 'Technical skill';
    return `
      <li class="skill-list-row">
        <div>
          <div class="skill-row-title">${escapeHtml(name)}</div>
          <div class="skill-row-sub">${escapeHtml(sub)}</div>
        </div>
        <span class="state-text ${matched ? 'matched' : 'missing'}">${matched ? '✓ Matched' : '○ Missing'}</span>
      </li>`;
  };

  container.innerHTML = `
    <div class="analysis-top-grid">
      <div class="card ring-card">
        <svg class="match-ring" viewBox="0 0 150 150" aria-label="Skill match ${m.score} percent">
          <circle class="ring-bg" cx="75" cy="75" r="${r}" />
          <circle
            class="ring-fg ${m.tone}"
            cx="75"
            cy="75"
            r="${r}"
            stroke-dasharray="${circ.toFixed(1)}"
            stroke-dashoffset="${offset.toFixed(1)}"
            transform="rotate(-90 75 75)"
          />
          <text class="ring-text tabular-nums" x="75" y="72" text-anchor="middle">${m.score}%</text>
          <text class="ring-sub" x="75" y="92" text-anchor="middle">Match score</text>
        </svg>
        <p class="readiness-label">${escapeHtml(m.tier)}</p>
        <p class="card-meta" style="margin:0;">${m.branchFit ? `Open to ${escapeHtml(state.profile.branch)}` : `Preferred branches: ${escapeHtml((internship.branches || []).join(', '))}`}</p>
      </div>

      <div class="card">
        <div class="card-body analysis-role-details">
          <div>
            <p class="card-kicker">${escapeHtml(internship.company)} · ${escapeHtml(internship.track)}</p>
            <h2 class="card-title" style="font-size:1.45rem;">${escapeHtml(internship.title)}</h2>
            <p class="card-meta">${escapeHtml(internship.location)} · ${escapeHtml(internship.mode)} · ${escapeHtml(internship.duration)}${internship.stipend ? ` · ${escapeHtml(internship.stipend)}` : ''}</p>
            <p class="card-text">${escapeHtml(internship.description)}</p>
          </div>
          <div>
            <div class="analysis-stat-row">
              <div>
                <span class="analysis-stat-val tabular-nums">${m.matchedRequired.length}/${m.totalRequired}</span>
                <span class="analysis-stat-lbl">Core skills matched</span>
              </div>
              <div>
                <span class="analysis-stat-val tabular-nums">${m.matchedPreferred.length}/${m.totalPreferred}</span>
                <span class="analysis-stat-lbl">Preferred matched</span>
              </div>
              <div>
                <span class="analysis-stat-val tabular-nums">${m.estGapHours}h</span>
                <span class="analysis-stat-lbl">Est. gap study time</span>
              </div>
            </div>
            <div class="inline-actions" style="margin-top:18px;">
              <a href="#roadmap" class="btn btn-primary btn-sm">Generate learning roadmap</a>
              <a href="#skills" class="btn btn-outline btn-sm">Update my skills</a>
              ${applyHref ? `<a href="${escapeHtml(applyHref)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-sm">Company careers →</a>` : ''}
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="gap-columns">
      <div class="card">
        <div class="card-body">
          <h3 class="card-title">Core Required Skills (75% weight)</h3>
          <p class="card-meta">${m.missingRequired.length === 0 ? 'Great job — you cover every required core skill.' : `${m.missingRequired.length} required skill${m.missingRequired.length === 1 ? '' : 's'} to prioritize.`}</p>
          <ul class="skill-list-clean">
            ${[...m.matchedRequired.map((id) => renderRow(id, true)), ...m.missingRequired.map((id) => renderRow(id, false))].join('') || '<li class="skill-list-row">None listed</li>'}
          </ul>
        </div>
      </div>

      <div class="card">
        <div class="card-body">
          <h3 class="card-title">Preferred Bonus Skills (25% weight)</h3>
          <p class="card-meta">Optional strengths that help your application stand out.</p>
          <ul class="skill-list-clean">
            ${[...m.matchedPreferred.map((id) => renderRow(id, true)), ...m.missingPreferred.map((id) => renderRow(id, false))].join('') || '<li class="skill-list-row"><span class="skill-row-sub">No bonus skills listed for this role.</span></li>'}
          </ul>
        </div>
      </div>
    </div>
  `;
}

/* ---------- 7. Learning Roadmap Page ---------- */
function renderRoadmapPage() {
  const selectEl = document.getElementById('roadmap-internship-select');
  const summaryEl = document.getElementById('roadmap-summary-bar');
  const timelineEl = document.getElementById('roadmap-timeline');
  if (!summaryEl || !timelineEl) return;

  populateInternshipSelect(selectEl);
  const skillMap = buildSkillMap(state.skills);
  const internship = state.internships.find((i) => i.id === state.selectedInternshipId) || state.rankedMatches[0]?.internship;

  if (!internship) {
    summaryEl.innerHTML = '';
    timelineEl.innerHTML = `<div class="card empty-state-card"><p class="card-text">Select an internship to view your roadmap.</p></div>`;
    return;
  }

  const match = analyzeInternshipMatch(state.profile.skills || [], internship, skillMap, state.profile.branch);
  const roadmap = generateLearningRoadmap(match, skillMap, state.profile.completedRoadmapSteps || []);

  if (!roadmap.steps.length) {
    summaryEl.innerHTML = '';
    timelineEl.innerHTML = `
      <div class="card empty-state-card">
        <h2 class="card-title">You match 100% of ${escapeHtml(internship.title)}</h2>
        <p class="card-text">No skill gaps remain for this listing. Explore more ambitious roles or export your readiness report.</p>
        <div class="empty-actions">
          <a href="#internships" class="btn btn-primary">Explore more internships</a>
        </div>
      </div>`;
    return;
  }

  summaryEl.innerHTML = `
    <div class="card roadmap-summary">
      <div class="roadmap-summary-stats">
        <div>
          <span class="analysis-stat-val tabular-nums">${roadmap.completionPct}%</span>
          <span class="analysis-stat-lbl">Completed (${roadmap.completedCount}/${roadmap.totalSteps} steps)</span>
        </div>
        <div>
          <span class="analysis-stat-val tabular-nums">${roadmap.totalWeeks} wks</span>
          <span class="analysis-stat-lbl">Estimated schedule</span>
        </div>
        <div>
          <span class="analysis-stat-val tabular-nums">${roadmap.completedHours}/${roadmap.totalHours}h</span>
          <span class="analysis-stat-lbl">Study hours logged</span>
        </div>
      </div>
      <div style="min-width:180px;">
        <div class="progress-track">
          <div class="progress-fill ${roadmap.completionPct === 100 ? 'high' : ''}" style="width:${roadmap.completionPct}%;"></div>
        </div>
      </div>
    </div>`;

  timelineEl.innerHTML = roadmap.steps
    .map((step) => {
      const href = safeUrl(step.resourceUrl);
      const resourceHtml = href
        ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" class="text-link">${escapeHtml(step.resourceTitle)} ↗</a>`
        : escapeHtml(step.resourceTitle);
      return `
        <article class="card roadmap-week-card ${step.completed ? 'completed' : ''}">
          <div class="roadmap-week-badge">${escapeHtml(step.weekLabel)}</div>
          <div>
            <h2 class="roadmap-step-title">${escapeHtml(step.name)}</h2>
            <p class="roadmap-step-desc">${escapeHtml(step.description)}</p>
            <div class="roadmap-step-meta">
              <span>${escapeHtml(step.priority)}</span>
              <span aria-hidden="true">·</span>
              <span>${escapeHtml(step.difficulty)}</span>
              <span aria-hidden="true">·</span>
              <span class="tabular-nums">${step.estHours} hrs</span>
              <span aria-hidden="true">·</span>
              ${resourceHtml}
            </div>
          </div>
          <label class="roadmap-check-label">
            <input type="checkbox" data-roadmap-step="${escapeHtml(step.stepId)}" ${step.completed ? 'checked' : ''} />
            <span>${step.completed ? 'Done' : 'Mark done'}</span>
          </label>
        </article>`;
    })
    .join('');

  timelineEl.querySelectorAll('[data-roadmap-step]').forEach((checkbox) => {
    checkbox.addEventListener('change', async () => {
      const stepId = checkbox.dataset.roadmapStep;
      const set = new Set(state.profile.completedRoadmapSteps || []);
      if (checkbox.checked) {
        if (set.size >= LIMITS.ROADMAP_STEPS_MAX) {
          toast('Maximum tracked roadmap steps reached.', 'warning');
          checkbox.checked = false;
          return;
        }
        set.add(stepId);
      } else {
        set.delete(stepId);
      }
      state.profile.completedRoadmapSteps = [...set];
      renderRoadmapPage();
      if (state.user && state.user.emailVerified) {
        try {
          state.profile = await upsertStudentProfile(state.user, state.profile);
        } catch {
          toast('Could not save progress right now.', 'warning');
        }
      } else {
        saveGuestDraft(state.profile);
      }
    });
  });
}

/* ---------- Actions: Export & Google Sheet Sync ---------- */
function handleExportStudentExcel() {
  const skillMap = buildSkillMap(state.skills);
  const internship = state.internships.find((i) => i.id === state.selectedInternshipId) || state.rankedMatches[0]?.internship;
  const match = internship
    ? analyzeInternshipMatch(state.profile.skills || [], internship, skillMap, state.profile.branch)
    : null;
  const roadmap = generateLearningRoadmap(match, skillMap, state.profile.completedRoadmapSteps || []);
  try {
    const mode = exportStudentReportExcel(state.profile, state.rankedMatches, roadmap, skillMap, internship);
    toast(mode === 'csv-fallback' ? 'Downloaded as CSV (SheetJS CDN unavailable).' : 'Excel report downloaded.', 'success');
  } catch (err) {
    toast(err.message || 'Export failed.', 'error');
  }
}

async function handleSyncCurrentStudentToSheet() {
  const btn = document.getElementById('skills-sync-sheet-btn');
  if (btn) btn.disabled = true;
  const skillMap = buildSkillMap(state.skills);

  try {
    const res = await syncStudentToSheet(state.profile, state.rankedMatches, skillMap);
    if (res.ok) {
      state.profile.sheetSyncedAt = res.timestamp;
      if (state.user && state.user.emailVerified) {
        await updateStudentSheetSync(state.user.uid, res.timestamp);
      } else {
        saveGuestDraft(state.profile);
      }
      const syncLine = document.getElementById('profile-sync-status');
      if (syncLine) syncLine.textContent = `Last synced to Google Sheet: ${formatDateShort(res.timestamp)}`;
      toast('Profile synced to Google Sheet.', 'success');
    } else {
      toast(res.message, 'warning');
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ---------- Admin Context ---------- */
function getAdminContext() {
  return {
    isAdmin: state.isAdmin,
    internships: state.internships,
    skills: state.skills,
    getState: () => state,
    toast,
    openModal,
    closeModal,
    openConfirmModal,
    reloadCatalogAndAdmin: async () => {
      const cat = await fetchCatalog();
      state.skills = cat.skills;
      state.internships = cat.internships;
      renderHomeStats();
      recomputeMatches();
      await loadAndRenderAdmin(getAdminContext());
    },
  };
}

/* ---------- Event Wiring ---------- */
function bindEvents() {
  // Theme toggle
  document.getElementById('theme-toggle')?.addEventListener('click', toggleTheme);

  // Mobile menu
  document.getElementById('mobile-menu-btn')?.addEventListener('click', () => {
    const drawer = document.getElementById('mobile-drawer');
    const isHidden = drawer.classList.toggle('hidden');
    document.getElementById('mobile-menu-btn').setAttribute('aria-expanded', String(!isHidden));
  });

  // User dropdown
  document.getElementById('user-menu-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const dd = document.getElementById('user-dropdown');
    const hidden = dd.classList.toggle('hidden');
    document.getElementById('user-menu-btn').setAttribute('aria-expanded', String(!hidden));
  });

  document.addEventListener('click', (e) => {
    const menu = document.getElementById('header-user-menu');
    if (menu && !menu.contains(e.target)) {
      document.getElementById('user-dropdown')?.classList.add('hidden');
    }
  });

  // Modal close
  document.getElementById('modal-close-btn')?.addEventListener('click', closeModal);
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });

  // Hash routing (browser Back/Forward works natively)
  window.addEventListener('hashchange', () => {
    applyRoute(getRouteFromHash());
  });

  // Track shortcut cards on Home
  document.querySelectorAll('[data-filter-track]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const select = document.getElementById('intern-track-filter');
      if (select) select.value = btn.dataset.filterTrack;
      navigate('internships');
    });
  });

  // Google Sign-In buttons
  const handleGoogleSignIn = async () => {
    try {
      await loginWithGoogle();
      toast('Signed in successfully.', 'success');
      navigate('skills');
    } catch (err) {
      toast(formatAuthError(err), 'error');
    }
  };
  document.getElementById('login-google-btn')?.addEventListener('click', handleGoogleSignIn);
  document.getElementById('register-google-btn')?.addEventListener('click', handleGoogleSignIn);

  // Email Login
  document.getElementById('login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('login-error');
    errEl.classList.add('hidden');
    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;

    try {
      await loginWithEmail(email, password);
      toast('Welcome back to SkillBridge.', 'success');
      navigate('skills');
    } catch (err) {
      errEl.textContent = formatAuthError(err);
      errEl.classList.remove('hidden');
    }
  });

  // Forgot password
  document.getElementById('forgot-password-btn')?.addEventListener('click', async () => {
    const email = document.getElementById('login-email').value.trim();
    if (!email) {
      toast('Enter your email address in the field above first.', 'warning');
      return;
    }
    try {
      await requestPasswordReset(email);
      toast('Password reset email sent.', 'success');
    } catch (err) {
      toast(formatAuthError(err), 'error');
    }
  });

  // Email Registration
  document.getElementById('register-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('register-error');
    errEl.classList.add('hidden');

    const draft = {
      name: document.getElementById('reg-name').value.trim(),
      email: document.getElementById('reg-email').value.trim(),
      branch: document.getElementById('reg-branch').value,
      year: document.getElementById('reg-year').value,
      cgpa: Number(document.getElementById('reg-cgpa').value),
      college: document.getElementById('reg-college').value.trim(),
      targetRole: document.getElementById('reg-target').value.trim(),
      bio: '',
      skills: [],
      savedInternships: [],
      completedRoadmapSteps: [],
    };
    const password = document.getElementById('reg-password').value;

    try {
      const user = await registerWithEmail(draft.email, password, draft.name);
      state.profile = { ...createEmptyProfile(), ...draft, uid: user.uid };
      saveGuestDraft(state.profile);
      toast('Account created! Please verify your email link to enable cloud saves.', 'info');
      navigate('skills');
    } catch (err) {
      errEl.textContent = formatAuthError(err);
      errEl.classList.remove('hidden');
    }
  });

  // Sign out
  const handleLogout = async () => {
    await logoutUser();
    state.user = null;
    state.isAdmin = false;
    state.profile = loadGuestDraft();
    renderHeaderAuth();
    toast('Signed out.', 'info');
    navigate('home');
  };
  document.getElementById('logout-btn')?.addEventListener('click', handleLogout);
  document.getElementById('mobile-logout-btn')?.addEventListener('click', handleLogout);

  // Skills & profile actions
  document.getElementById('profile-form')?.addEventListener('submit', handleSaveProfile);
  document.getElementById('save-profile-top-btn')?.addEventListener('click', handleSaveProfile);
  document.getElementById('skill-search-input')?.addEventListener('input', renderSkillOptionsGrid);
  document.getElementById('clear-skills-btn')?.addEventListener('click', () => {
    state.profile.skills = [];
    updateSelectedSkillCount();
    renderSkillOptionsGrid();
    recomputeMatches();
    if (!state.user) saveGuestDraft(state.profile);
  });
  document.getElementById('skills-sync-sheet-btn')?.addEventListener('click', handleSyncCurrentStudentToSheet);
  document.getElementById('skills-export-xlsx-btn')?.addEventListener('click', handleExportStudentExcel);
  document.getElementById('dropdown-export-btn')?.addEventListener('click', handleExportStudentExcel);
  document.getElementById('skills-export-csv-btn')?.addEventListener('click', () => {
    exportSkillsCsv(state.profile, buildSkillMap(state.skills));
    toast('Skills CSV downloaded.', 'success');
  });
  document.getElementById('skills-export-json-btn')?.addEventListener('click', () => {
    downloadJson(state.profile, `skillbridge-profile-${new Date().toISOString().slice(0, 10)}.json`);
    toast('JSON backup downloaded.', 'success');
  });

  // Internships filters
  ['intern-search-input', 'intern-track-filter', 'intern-branch-filter', 'intern-mode-filter'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener(id === 'intern-search-input' ? 'input' : 'change', renderInternshipsPage);
  });
  document.getElementById('intern-saved-toggle')?.addEventListener('click', (e) => {
    state.savedOnlyFilter = !state.savedOnlyFilter;
    e.currentTarget.setAttribute('aria-pressed', String(state.savedOnlyFilter));
    e.currentTarget.classList.toggle('active-filter', state.savedOnlyFilter);
    renderInternshipsPage();
  });
  document.getElementById('intern-reset-filters')?.addEventListener('click', () => {
    document.getElementById('intern-search-input').value = '';
    document.getElementById('intern-track-filter').value = 'ALL';
    document.getElementById('intern-branch-filter').value = 'ALL';
    document.getElementById('intern-mode-filter').value = 'ALL';
    state.savedOnlyFilter = false;
    const savedBtn = document.getElementById('intern-saved-toggle');
    savedBtn?.setAttribute('aria-pressed', 'false');
    savedBtn?.classList.remove('active-filter');
    renderInternshipsPage();
  });
  document.getElementById('internships-export-xlsx-btn')?.addEventListener('click', handleExportStudentExcel);

  // Analysis & Roadmap selectors & exports
  document.getElementById('analysis-internship-select')?.addEventListener('change', (e) => {
    setSelectedInternship(e.target.value);
    renderAnalysisPage();
  });
  document.getElementById('analysis-export-btn')?.addEventListener('click', handleExportStudentExcel);

  document.getElementById('roadmap-internship-select')?.addEventListener('change', (e) => {
    setSelectedInternship(e.target.value);
    renderRoadmapPage();
  });
  document.getElementById('roadmap-export-xlsx-btn')?.addEventListener('click', handleExportStudentExcel);
  document.getElementById('roadmap-export-csv-btn')?.addEventListener('click', () => {
    const skillMap = buildSkillMap(state.skills);
    const internship = state.internships.find((i) => i.id === state.selectedInternshipId);
    const match = internship ? analyzeInternshipMatch(state.profile.skills || [], internship, skillMap, state.profile.branch) : null;
    const roadmap = generateLearningRoadmap(match, skillMap, state.profile.completedRoadmapSteps || []);
    exportRoadmapCsv(roadmap, internship);
    toast('Roadmap CSV downloaded.', 'success');
  });

  // Privacy actions
  document.getElementById('privacy-export-btn')?.addEventListener('click', () => {
    downloadJson(
      { profile: state.profile, exportedAt: new Date().toISOString() },
      `skillbridge-data-${new Date().toISOString().slice(0, 10)}.json`
    );
    toast('Data archive downloaded.', 'success');
  });
  document.getElementById('privacy-delete-account-btn')?.addEventListener('click', () => {
    if (!state.user) return;
    openConfirmModal(
      'Delete cloud profile',
      'This permanently deletes your profile, selected skills, and roadmap progress from Cloud Firestore.',
      async () => {
        await deleteStudentProfile(state.user.uid);
        state.profile = createEmptyProfile();
        toast('Your cloud profile was deleted.', 'success');
        navigate('home');
      }
    );
  });

  // Admin Console bindings
  bindAdminEvents(getAdminContext());
}

/* ---------- Boot Sequence ---------- */
async function boot() {
  state.profile = loadGuestDraft();
  bindEvents();

  await initFirebase();
  const { isConfigured } = getFirebaseServices();

  if (!isConfigured) {
    showGlobalAlert(
      '<span><strong>Preview mode:</strong> Firebase placeholders are still active in <code>config.js</code>. Paste your Firebase credentials to enable live sign-in and Cloud Firestore sync.</span>',
      'warning'
    );
  }

  const catalog = await fetchCatalog();
  state.skills = catalog.skills;
  state.internships = catalog.internships;
  renderHomeStats();
  recomputeMatches();

  subscribeAuth(async (user) => {
    state.authReady = true;
    state.user = user || null;

    if (user) {
      state.isAdmin = await checkIsAdmin(user);

      if (!user.emailVerified) {
        showGlobalAlert(
          '<span>Please verify your email address to save your profile to Cloud Firestore.</span><button type="button" class="btn btn-outline btn-sm" id="resend-verify-btn">Resend verification email</button>',
          'warning'
        );
        document.getElementById('resend-verify-btn')?.addEventListener('click', async () => {
          try {
            await resendVerificationEmail();
            toast('Verification email sent.', 'success');
          } catch {
            toast('Could not send email right now.', 'error');
          }
        });
      } else {
        hideGlobalAlert();
        try {
          const remote = await fetchStudentProfile(user.uid);
          if (remote) {
            state.profile = { ...createEmptyProfile(), ...remote };
          } else {
            const guest = loadGuestDraft();
            const initial = {
              ...createEmptyProfile(),
              ...guest,
              uid: user.uid,
              name: guest.name || user.displayName || (user.email || 'Student').split('@')[0],
              email: user.email || '',
            };
            state.profile = await upsertStudentProfile(user, initial);
          }
        } catch (err) {
          console.warn('Could not load student profile:', err);
          state.profile = {
            ...createEmptyProfile(),
            uid: user.uid,
            name: user.displayName || '',
            email: user.email || '',
          };
        }
      }
    } else {
      state.isAdmin = false;
      if (isConfigured) hideGlobalAlert();
      state.profile = loadGuestDraft();
    }

    renderHeaderAuth();
    recomputeMatches();
    applyRoute(getRouteFromHash());
  });

  // Render initial route immediately without waiting on network
  renderHeaderAuth();
  applyRoute(getRouteFromHash());
}

boot();

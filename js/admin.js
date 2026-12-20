/**
 * Admin Dashboard Controller (Chart.js analytics, student table,
 * Internship CRUD, Skill taxonomy CRUD, seeding, and Google Sheet setup guide).
 */

import {
  escapeHtml,
  formatDateShort,
  safeUrl,
  VALID_BRANCHES,
  VALID_DIFFICULTIES,
  VALID_MODES,
  VALID_SKILL_CATEGORIES,
  VALID_TRACKS,
} from './utils.js';
import {
  buildSkillMap,
  computeAdminAnalytics,
  rankInternships,
} from './matcher.js';
import {
  fetchAllStudents,
  removeInternship,
  removeSkillOption,
  saveInternship,
  saveSkillOption,
  seedDefaultCatalog,
} from './db.js';
import {
  APPS_SCRIPT_TEMPLATE,
  buildStudentSheetRow,
  getSheetsStatus,
  syncBatchStudentsToSheet,
} from './sheets.js';
import { exportAdminReportExcel } from './export.js';

let charts = { branch: null, readiness: null, gaps: null };
let adminStudents = [];
let activeAdminTab = 'overview';

function destroyCharts() {
  for (const key of Object.keys(charts)) {
    if (charts[key]) {
      charts[key].destroy();
      charts[key] = null;
    }
  }
}

function getChartTheme() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  return {
    text: isDark ? '#cbd5e1' : '#334155',
    grid: isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 32, 54, 0.08)',
    primary: isDark ? '#3b82f6' : '#1d4ed8',
    navy: isDark ? '#60a5fa' : '#0b1f3a',
    sky: isDark ? '#38bdf8' : '#0284c7',
    success: isDark ? '#34d399' : '#047857',
    warning: isDark ? '#fbbf24' : '#d97706',
    muted: isDark ? '#475569' : '#94a3b8',
  };
}

export function renderAdminCharts(internships, skills) {
  const Chart = window.Chart;
  if (!Chart) return;
  const analytics = computeAdminAnalytics(adminStudents, internships, skills);
  const t = getChartTheme();

  destroyCharts();

  const branchCanvas = document.getElementById('chart-branch');
  if (branchCanvas) {
    charts.branch = new Chart(branchCanvas, {
      type: 'bar',
      data: {
        labels: Object.keys(analytics.branchCounts),
        datasets: [
          {
            label: 'Students',
            data: Object.values(analytics.branchCounts),
            backgroundColor: t.primary,
            borderRadius: 6,
            maxBarThickness: 42,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: t.text }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { precision: 0, color: t.text }, grid: { color: t.grid } },
        },
      },
    });
  }

  const readyCanvas = document.getElementById('chart-readiness');
  if (readyCanvas) {
    const vals = Object.values(analytics.readinessCounts);
    charts.readiness = new Chart(readyCanvas, {
      type: 'doughnut',
      data: {
        labels: Object.keys(analytics.readinessCounts),
        datasets: [
          {
            data: vals.some((v) => v > 0) ? vals : [0, 0, 1],
            backgroundColor: vals.some((v) => v > 0)
              ? [t.success, t.primary, t.warning]
              : [t.muted, t.muted, t.muted],
            borderWidth: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '64%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: t.text, boxWidth: 12, padding: 14 },
          },
        },
      },
    });
  }

  const gapsCanvas = document.getElementById('chart-gaps');
  if (gapsCanvas) {
    const gapLabels = analytics.topGaps.length ? analytics.topGaps.map((g) => g.name) : ['No student skill gaps yet'];
    const gapCounts = analytics.topGaps.length ? analytics.topGaps.map((g) => g.count) : [0];
    charts.gaps = new Chart(gapsCanvas, {
      type: 'bar',
      data: {
        labels: gapLabels,
        datasets: [
          {
            label: 'Students missing skill',
            data: gapCounts,
            backgroundColor: t.sky,
            borderRadius: 6,
            maxBarThickness: 28,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { beginAtZero: true, ticks: { precision: 0, color: t.text }, grid: { color: t.grid } },
          y: { ticks: { color: t.text }, grid: { display: false } },
        },
      },
    });
  }
}

export async function loadAndRenderAdmin(ctx) {
  const { isAdmin, internships, skills, toast } = ctx;
  const deniedEl = document.getElementById('admin-access-denied');
  const workspaceEl = document.getElementById('admin-workspace');

  if (!isAdmin) {
    deniedEl?.classList.remove('hidden');
    workspaceEl?.classList.add('hidden');
    destroyCharts();
    return;
  }

  deniedEl?.classList.add('hidden');
  workspaceEl?.classList.remove('hidden');

  try {
    adminStudents = await fetchAllStudents();
  } catch (err) {
    toast(err.message || 'Could not load student records.', 'error');
    adminStudents = [];
  }

  updateAdminView(internships, skills, ctx);
}

export function updateAdminView(internships, skills, ctx) {
  const analytics = computeAdminAnalytics(adminStudents, internships, skills);

  document.getElementById('kpi-students').textContent = String(analytics.totalStudents);
  document.getElementById('kpi-avg-match').textContent = `${analytics.avgBestMatch}%`;
  document.getElementById('kpi-internships').textContent = String(analytics.activeInternships);
  document.getElementById('kpi-skills').textContent = String(analytics.totalSkills);

  if (activeAdminTab === 'overview') {
    renderAdminCharts(internships, skills);
  }
  renderAdminStudentsTable(internships, skills);
  renderAdminInternshipsTable(internships, ctx);
  renderAdminSkillsTable(skills, ctx);
}

function renderAdminStudentsTable(internships, skills) {
  const tbody = document.getElementById('admin-students-tbody');
  if (!tbody) return;
  const queryText = (document.getElementById('admin-student-search')?.value || '').trim().toLowerCase();
  const skillMap = buildSkillMap(skills);

  const filtered = adminStudents.filter((st) => {
    if (!queryText) return true;
    const hay = `${st.name || ''} ${st.email || ''} ${st.branch || ''} ${st.college || ''} ${st.targetRole || ''}`.toLowerCase();
    return hay.includes(queryText);
  });

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-subtle);padding:28px;">No student profiles found yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((st) => {
      const ranked = rankInternships(st.skills || [], internships, skillMap, st.branch);
      const best = ranked[0];
      const score = best ? best.score : 0;
      const tone = score >= 75 ? 'tone-high' : score >= 45 ? 'tone-mid' : 'tone-low';
      return `
        <tr>
          <td>
            <div class="cell-primary">${escapeHtml(st.name || 'Unnamed')}</div>
            <div class="cell-secondary">${escapeHtml(st.email || '')}</div>
          </td>
          <td>${escapeHtml(st.branch || '')} · ${escapeHtml(st.year || '')}</td>
          <td class="num">${Number(st.cgpa || 0).toFixed(2)}</td>
          <td class="num">${(st.skills || []).length}</td>
          <td class="num"><strong class="${tone}">${score}%</strong></td>
          <td>${escapeHtml(st.targetRole || best?.internship?.title || '—')}</td>
          <td>${escapeHtml(formatDateShort(st.sheetSyncedAt))}</td>
        </tr>
      `;
    })
    .join('');
}

function renderAdminInternshipsTable(internships, ctx) {
  const tbody = document.getElementById('admin-internships-tbody');
  const countEl = document.getElementById('admin-internships-count');
  if (!tbody) return;
  if (countEl) countEl.textContent = `${internships.length} internships`;

  if (!internships.length) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-subtle);padding:28px;">No internships yet. Click "Seed default catalog" or "Add internship".</td></tr>`;
    return;
  }

  tbody.innerHTML = internships
    .map(
      (i) => `
      <tr>
        <td>
          <div class="cell-primary">${escapeHtml(i.title)}</div>
          <div class="cell-secondary">${escapeHtml(i.company)} · ${escapeHtml(i.location)}</div>
        </td>
        <td>${escapeHtml(i.track)}</td>
        <td>${escapeHtml((i.branches || []).join(', '))}</td>
        <td>${escapeHtml(i.mode)}</td>
        <td class="num">${(i.requiredSkills || []).length}</td>
        <td>${i.isActive !== false ? 'Active' : 'Paused'}</td>
        <td class="actions-col">
          <button type="button" class="btn btn-ghost btn-sm" data-edit-intern="${escapeHtml(i.id)}">Edit</button>
          <button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger);" data-del-intern="${escapeHtml(i.id)}">Delete</button>
        </td>
      </tr>`
    )
    .join('');

  tbody.querySelectorAll('[data-edit-intern]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = internships.find((x) => x.id === btn.dataset.editIntern);
      if (target) openInternshipModal(target, ctx);
    });
  });

  tbody.querySelectorAll('[data-del-intern]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.delIntern;
      const target = internships.find((x) => x.id === id);
      ctx.openConfirmModal(
        'Delete internship',
        `Remove "${target?.title || id}" from Firestore? This cannot be undone.`,
        async () => {
          await removeInternship(id);
          ctx.toast('Internship removed.', 'success');
          await ctx.reloadCatalogAndAdmin();
        }
      );
    });
  });
}

function renderAdminSkillsTable(skills, ctx) {
  const tbody = document.getElementById('admin-skills-tbody');
  const countEl = document.getElementById('admin-skills-count');
  if (!tbody) return;
  if (countEl) countEl.textContent = `${skills.length} skills`;

  if (!skills.length) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-subtle);padding:28px;">No skills yet. Click "Seed default catalog" or "Add skill option".</td></tr>`;
    return;
  }

  tbody.innerHTML = skills
    .map((s) => {
      const href = safeUrl(s.resourceUrl);
      const resLink = href
        ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" class="text-link">${escapeHtml(s.resourceTitle || 'Open resource')}</a>`
        : escapeHtml(s.resourceTitle || '—');
      return `
        <tr>
          <td>
            <div class="cell-primary">${escapeHtml(s.name)}</div>
            <div class="cell-secondary">${escapeHtml(s.id)}</div>
          </td>
          <td>${escapeHtml(s.category)}</td>
          <td>${escapeHtml(s.difficulty)}</td>
          <td class="num">${Number(s.estHours) || 0}h</td>
          <td>${resLink}</td>
          <td class="actions-col">
            <button type="button" class="btn btn-ghost btn-sm" data-edit-skill="${escapeHtml(s.id)}">Edit</button>
            <button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger);" data-del-skill="${escapeHtml(s.id)}">Delete</button>
          </td>
        </tr>`;
    })
    .join('');

  tbody.querySelectorAll('[data-edit-skill]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = skills.find((x) => x.id === btn.dataset.editSkill);
      if (target) openSkillModal(target, ctx);
    });
  });

  tbody.querySelectorAll('[data-del-skill]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.delSkill;
      const target = skills.find((x) => x.id === id);
      ctx.openConfirmModal(
        'Delete skill option',
        `Remove "${target?.name || id}" from the skill taxonomy?`,
        async () => {
          await removeSkillOption(id);
          ctx.toast('Skill option removed.', 'success');
          await ctx.reloadCatalogAndAdmin();
        }
      );
    });
  });
}

function openInternshipModal(existing, ctx) {
  const isEdit = Boolean(existing);
  const selectedBranches = new Set(existing?.branches || ['CSE', 'IT']);
  const reqText = (existing?.requiredSkills || []).join(', ');
  const prefText = (existing?.preferredSkills || []).join(', ');

  const bodyHtml = `
    <form id="modal-intern-form" class="form-grid">
      <div class="form-group">
        <label for="mi-title">Role title</label>
        <input type="text" id="mi-title" required maxlength="120" value="${escapeHtml(existing?.title || '')}" placeholder="Backend Engineering Intern" />
      </div>
      <div class="form-group">
        <label for="mi-company">Company</label>
        <input type="text" id="mi-company" required maxlength="100" value="${escapeHtml(existing?.company || '')}" placeholder="Acme Labs" />
      </div>
      <div class="form-group">
        <label for="mi-track">Track</label>
        <select id="mi-track">
          ${VALID_TRACKS.map((tr) => `<option value="${escapeHtml(tr)}" ${existing?.track === tr ? 'selected' : ''}>${escapeHtml(tr)}</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label for="mi-mode">Work mode</label>
        <select id="mi-mode">
          ${VALID_MODES.map((m) => `<option value="${escapeHtml(m)}" ${existing?.mode === m ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label for="mi-location">Location</label>
        <input type="text" id="mi-location" required maxlength="100" value="${escapeHtml(existing?.location || 'Remote')}" />
      </div>
      <div class="form-group">
        <label for="mi-duration">Duration</label>
        <input type="text" id="mi-duration" required maxlength="40" value="${escapeHtml(existing?.duration || '3 months')}" />
      </div>
      <div class="form-group">
        <label for="mi-stipend">Stipend</label>
        <input type="text" id="mi-stipend" maxlength="60" value="${escapeHtml(existing?.stipend || '')}" placeholder="₹25,000 / mo" />
      </div>
      <div class="form-group">
        <label for="mi-apply">Application URL (https://)</label>
        <input type="url" id="mi-apply" maxlength="300" value="${escapeHtml(existing?.applyUrl || '')}" placeholder="https://..." />
      </div>
      <div class="form-group span-2">
        <label>Eligible branches</label>
        <div style="display:flex;flex-wrap:wrap;gap:12px;">
          ${VALID_BRANCHES.map(
            (b) => `
            <label style="display:inline-flex;align-items:center;gap:6px;font-weight:500;cursor:pointer;">
              <input type="checkbox" name="mi-branch" value="${escapeHtml(b)}" ${selectedBranches.has(b) ? 'checked' : ''} style="width:auto;min-height:0;" />
              <span>${escapeHtml(b)}</span>
            </label>`
          ).join('')}
        </div>
      </div>
      <div class="form-group span-2">
        <label for="mi-req">Required skill IDs (comma-separated, e.g. python, sql, dsa)</label>
        <input type="text" id="mi-req" required value="${escapeHtml(reqText)}" />
      </div>
      <div class="form-group span-2">
        <label for="mi-pref">Preferred skill IDs (comma-separated)</label>
        <input type="text" id="mi-pref" value="${escapeHtml(prefText)}" />
      </div>
      <div class="form-group span-2">
        <label for="mi-desc">Role description</label>
        <textarea id="mi-desc" required rows="3" maxlength="800">${escapeHtml(existing?.description || '')}</textarea>
      </div>
      <div class="form-group span-2">
        <label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;font-weight:500;">
          <input type="checkbox" id="mi-active" ${existing?.isActive !== false ? 'checked' : ''} style="width:auto;min-height:0;" />
          <span>Listing is active and visible to students</span>
        </label>
      </div>
      <div class="span-2" style="display:flex;justify-content:flex-end;gap:10px;margin-top:8px;">
        <button type="button" class="btn btn-outline" id="mi-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save changes' : 'Create internship'}</button>
      </div>
    </form>
  `;

  ctx.openModal(isEdit ? 'Edit internship' : 'Add internship', bodyHtml);
  document.getElementById('mi-cancel')?.addEventListener('click', ctx.closeModal);
  document.getElementById('modal-intern-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const branches = Array.from(document.querySelectorAll('input[name="mi-branch"]:checked')).map((el) => el.value);
    const parseList = (val) =>
      val
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);

    try {
      await saveInternship(
        {
          id: existing?.id,
          title: document.getElementById('mi-title').value,
          company: document.getElementById('mi-company').value,
          track: document.getElementById('mi-track').value,
          mode: document.getElementById('mi-mode').value,
          location: document.getElementById('mi-location').value,
          duration: document.getElementById('mi-duration').value,
          stipend: document.getElementById('mi-stipend').value,
          applyUrl: document.getElementById('mi-apply').value,
          branches,
          requiredSkills: parseList(document.getElementById('mi-req').value),
          preferredSkills: parseList(document.getElementById('mi-pref').value),
          description: document.getElementById('mi-desc').value,
          isActive: document.getElementById('mi-active').checked,
        },
        isEdit
      );
      ctx.closeModal();
      ctx.toast(isEdit ? 'Internship updated.' : 'Internship created.', 'success');
      await ctx.reloadCatalogAndAdmin();
    } catch (err) {
      ctx.toast(err.message || 'Could not save internship.', 'error');
    }
  });
}

function openSkillModal(existing, ctx) {
  const isEdit = Boolean(existing);
  const bodyHtml = `
    <form id="modal-skill-form" class="form-grid">
      <div class="form-group">
        <label for="ms-name">Skill name</label>
        <input type="text" id="ms-name" required maxlength="80" value="${escapeHtml(existing?.name || '')}" placeholder="e.g. TypeScript" />
      </div>
      <div class="form-group">
        <label for="ms-category">Category</label>
        <select id="ms-category">
          ${VALID_SKILL_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}" ${existing?.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label for="ms-diff">Difficulty</label>
        <select id="ms-diff">
          ${VALID_DIFFICULTIES.map((d) => `<option value="${escapeHtml(d)}" ${existing?.difficulty === d ? 'selected' : ''}>${escapeHtml(d)}</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label for="ms-hours">Estimated study hours</label>
        <input type="number" id="ms-hours" required min="1" max="300" value="${Number(existing?.estHours || 16)}" />
      </div>
      <div class="form-group">
        <label for="ms-res-title">Learning resource title</label>
        <input type="text" id="ms-res-title" maxlength="140" value="${escapeHtml(existing?.resourceTitle || '')}" placeholder="Official Docs" />
      </div>
      <div class="form-group">
        <label for="ms-res-url">Learning resource URL</label>
        <input type="url" id="ms-res-url" maxlength="300" value="${escapeHtml(existing?.resourceUrl || '')}" placeholder="https://..." />
      </div>
      <div class="form-group span-2">
        <label for="ms-desc">Brief description</label>
        <textarea id="ms-desc" rows="2" maxlength="300">${escapeHtml(existing?.description || '')}</textarea>
      </div>
      <div class="span-2" style="display:flex;justify-content:flex-end;gap:10px;margin-top:8px;">
        <button type="button" class="btn btn-outline" id="ms-cancel">Cancel</button>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save changes' : 'Add skill'}</button>
      </div>
    </form>
  `;

  ctx.openModal(isEdit ? 'Edit skill option' : 'Add skill option', bodyHtml);
  document.getElementById('ms-cancel')?.addEventListener('click', ctx.closeModal);
  document.getElementById('modal-skill-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await saveSkillOption(
        {
          id: existing?.id,
          name: document.getElementById('ms-name').value,
          category: document.getElementById('ms-category').value,
          difficulty: document.getElementById('ms-diff').value,
          estHours: Number(document.getElementById('ms-hours').value),
          resourceTitle: document.getElementById('ms-res-title').value,
          resourceUrl: document.getElementById('ms-res-url').value,
          description: document.getElementById('ms-desc').value,
        },
        isEdit
      );
      ctx.closeModal();
      ctx.toast(isEdit ? 'Skill updated.' : 'Skill added.', 'success');
      await ctx.reloadCatalogAndAdmin();
    } catch (err) {
      ctx.toast(err.message || 'Could not save skill.', 'error');
    }
  });
}

function openSheetsGuideModal(ctx) {
  const status = getSheetsStatus();
  const sheetLink = status.sheetUrlConfigured
    ? `<a href="${escapeHtml(status.sheetUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">Open linked Google Sheet</a>`
    : `<span class="cell-secondary">Set <code>GOOGLE_SHEET_URL</code> in <code>config.js</code> to enable the direct link.</span>`;

  const bodyHtml = `
    <p class="card-text">Connect SkillBridge to any Google Sheet in three steps using Google Apps Script (no server required).</p>
    <p style="margin:12px 0;font-size:0.88rem;color:var(--text-muted);">
      Script URL: <strong>${status.scriptConfigured ? 'Configured' : 'Placeholder in config.js'}</strong> ·
      Sheet Secret: <strong>${status.secretConfigured ? 'Configured' : 'Placeholder in config.js'}</strong>
    </p>
    <div style="margin-bottom:14px;">${sheetLink}</div>
    <ol style="margin:0 0 12px 18px;font-size:0.88rem;color:var(--text-muted);display:flex;flex-direction:column;gap:6px;">
      <li>Create a Google Sheet and open <strong>Extensions → Apps Script</strong>.</li>
      <li>Paste the script below, add Script Property <code>SHEET_SECRET</code> matching <code>config.js</code>.</li>
      <li>Deploy as <strong>Web App</strong> (Execute as: Me, Who has access: Anyone) and paste the URL into <code>GOOGLE_SCRIPT_URL</code> in <code>config.js</code>.</li>
    </ol>
    <pre class="code-block" id="apps-script-code">${escapeHtml(APPS_SCRIPT_TEMPLATE)}</pre>
    <div style="display:flex;justify-content:flex-end;gap:10px;">
      <button type="button" class="btn btn-outline btn-sm" id="copy-script-btn">Copy Apps Script</button>
      <button type="button" class="btn btn-primary btn-sm" id="close-sheet-guide-btn">Done</button>
    </div>
  `;

  ctx.openModal('Google Sheets Integration Setup', bodyHtml);
  document.getElementById('close-sheet-guide-btn')?.addEventListener('click', ctx.closeModal);
  document.getElementById('copy-script-btn')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_TEMPLATE);
      ctx.toast('Apps Script code copied to clipboard.', 'success');
    } catch {
      ctx.toast('Copy failed — please select and copy the code block manually.', 'warning');
    }
  });
}

export function bindAdminEvents(ctx) {
  document.querySelectorAll('[data-admin-tab]').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      activeAdminTab = tabBtn.dataset.adminTab;
      document.querySelectorAll('[data-admin-tab]').forEach((b) => b.classList.toggle('active', b === tabBtn));
      document.querySelectorAll('.admin-tab-panel').forEach((p) => p.classList.add('hidden'));
      document.getElementById(`admin-panel-${activeAdminTab}`)?.classList.remove('hidden');
      if (activeAdminTab === 'overview') {
        const state = ctx.getState();
        renderAdminCharts(state.internships, state.skills);
      }
    });
  });

  document.getElementById('admin-student-search')?.addEventListener('input', () => {
    const state = ctx.getState();
    renderAdminStudentsTable(state.internships, state.skills);
  });

  document.getElementById('admin-refresh-students-btn')?.addEventListener('click', async () => {
    await ctx.reloadCatalogAndAdmin();
    ctx.toast('Student records refreshed.', 'success');
  });

  document.getElementById('admin-seed-catalog-btn')?.addEventListener('click', () => {
    ctx.openConfirmModal(
      'Seed default catalog',
      'Write all 36 default B.Tech/IT/ECE skills and 12 internships to Cloud Firestore? Existing items with the same IDs will be updated.',
      async () => {
        const res = await seedDefaultCatalog();
        ctx.toast(`Seeded ${res.skillsCount} skills and ${res.internshipsCount} internships.`, 'success');
        await ctx.reloadCatalogAndAdmin();
      }
    );
  });

  document.getElementById('admin-add-internship-btn')?.addEventListener('click', () => {
    openInternshipModal(null, ctx);
  });

  document.getElementById('admin-add-skill-btn')?.addEventListener('click', () => {
    openSkillModal(null, ctx);
  });

  document.getElementById('admin-sheet-guide-btn')?.addEventListener('click', () => {
    openSheetsGuideModal(ctx);
  });

  document.getElementById('admin-export-all-btn')?.addEventListener('click', () => {
    const state = ctx.getState();
    const skillMap = buildSkillMap(state.skills);
    try {
      const mode = exportAdminReportExcel(adminStudents, state.internships, state.skills, skillMap, rankInternships);
      ctx.toast(mode === 'csv-fallback' ? 'Exported as CSV (Excel CDN unavailable).' : 'Admin Excel report downloaded.', 'success');
    } catch (err) {
      ctx.toast(err.message || 'Export failed.', 'error');
    }
  });

  document.getElementById('admin-sync-all-sheets-btn')?.addEventListener('click', async () => {
    const state = ctx.getState();
    const skillMap = buildSkillMap(state.skills);
    if (!adminStudents.length) {
      ctx.toast('No student records to sync yet.', 'warning');
      return;
    }
    const rows = adminStudents.map((st) => {
      const ranked = rankInternships(st.skills || [], state.internships, skillMap, st.branch);
      return buildStudentSheetRow(st, ranked, skillMap);
    });
    const res = await syncBatchStudentsToSheet(rows);
    ctx.toast(res.message, res.ok ? 'success' : 'warning');
  });
}

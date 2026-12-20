/**
 * Client-side Export Module (Excel via SheetJS CDN, CSV, and JSON backup).
 * Includes spreadsheet formula-injection neutralization for all exported cells.
 */

import { getSkillDisplayName } from './matcher.js';

function safeCell(value) {
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  const str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function sanitizeRows(rows) {
  return rows.map((row) => {
    const out = {};
    for (const [k, v] of Object.entries(row)) {
      out[k] = safeCell(v);
    }
    return out;
  });
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function toCsv(rows) {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  const esc = (v) => `"${String(safeCell(v)).replaceAll('"', '""')}"`;
  const lines = [headers.map(esc).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => esc(row[h])).join(','));
  }
  return lines.join('\r\n');
}

function exportWorkbook(sheets, filename) {
  const XLSX = window.XLSX;
  if (!XLSX) {
    // Graceful fallback to CSV if CDN failed to load offline
    const first = sheets[0];
    if (first?.rows?.length) {
      downloadCsv(first.rows, filename.replace(/\.xlsx$/i, '.csv'));
      return 'csv-fallback';
    }
    throw new Error('SheetJS library did not load. Please check your internet connection.');
  }

  const wb = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const cleanRows = sheet.rows.length ? sanitizeRows(sheet.rows) : [{ Notice: 'No records available' }];
    const ws = XLSX.utils.json_to_sheet(cleanRows);
    const cols = Object.keys(cleanRows[0]).map((key) => ({
      wch: Math.min(44, Math.max(key.length + 4, 16)),
    }));
    ws['!cols'] = cols;
    XLSX.utils.book_append_sheet(wb, ws, sheet.name.slice(0, 31));
  }

  XLSX.writeFile(wb, filename);
  return 'xlsx';
}

export function downloadCsv(rows, filename) {
  const csv = toCsv(rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, filename);
}

export function downloadJson(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8;' });
  triggerDownload(blob, filename);
}

export function exportStudentReportExcel(profile, rankedMatches, roadmap, skillMap, selectedInternship) {
  const profileSheet = [
    {
      Name: profile.name || '',
      Email: profile.email || '',
      Branch: profile.branch || '',
      Year: profile.year || '',
      College: profile.college || '',
      CGPA: Number(profile.cgpa) || 0,
      'Target Role': profile.targetRole || '',
      'Selected Skills Count': (profile.skills || []).length,
      'Last Sheet Sync': profile.sheetSyncedAt || 'Never',
    },
  ];

  const skillsSheet = (profile.skills || []).map((id) => {
    const info = skillMap.get(id);
    return {
      'Skill ID': id,
      Skill: info?.name || id,
      Category: info?.category || 'General',
      Difficulty: info?.difficulty || '',
      'Est. Hours': info?.estHours || '',
    };
  });

  const matchesSheet = (rankedMatches || []).map((m) => ({
    Role: m.internship.title,
    Company: m.internship.company,
    Track: m.internship.track,
    Mode: m.internship.mode,
    Location: m.internship.location,
    Stipend: m.internship.stipend,
    'Match %': m.score,
    Readiness: m.tier,
    'Matched Core': m.matchedRequired.map((id) => getSkillDisplayName(id, skillMap)).join(', '),
    'Missing Core': m.missingRequired.map((id) => getSkillDisplayName(id, skillMap)).join(', '),
    'Est. Gap Hours': m.estGapHours,
  }));

  const roadmapSheet = (roadmap?.steps || []).map((s) => ({
    Week: s.weekLabel,
    Skill: s.name,
    Priority: s.priority,
    Category: s.category,
    Difficulty: s.difficulty,
    'Est. Hours': s.estHours,
    Status: s.completed ? 'Completed' : 'Pending',
    Resource: s.resourceTitle,
    Link: s.resourceUrl,
  }));

  const dateTag = new Date().toISOString().slice(0, 10);
  const roleTag = selectedInternship ? `-${selectedInternship.id.slice(0, 20)}` : '';
  return exportWorkbook(
    [
      { name: 'Profile', rows: profileSheet },
      { name: 'My Skills', rows: skillsSheet },
      { name: 'Internship Matches', rows: matchesSheet },
      { name: 'Learning Roadmap', rows: roadmapSheet },
    ],
    `skillbridge-report${roleTag}-${dateTag}.xlsx`
  );
}

export function exportRoadmapCsv(roadmap, internship) {
  const rows = (roadmap?.steps || []).map((s) => ({
    Week: s.weekLabel,
    Role: internship?.title || '',
    Skill: s.name,
    Priority: s.priority,
    Difficulty: s.difficulty,
    EstHours: s.estHours,
    Status: s.completed ? 'Completed' : 'Pending',
    Resource: s.resourceTitle,
    URL: s.resourceUrl,
  }));
  const dateTag = new Date().toISOString().slice(0, 10);
  downloadCsv(rows, `skillbridge-roadmap-${dateTag}.csv`);
}

export function exportSkillsCsv(profile, skillMap) {
  const rows = (profile.skills || []).map((id) => {
    const info = skillMap.get(id);
    return {
      Student: profile.name || '',
      Branch: profile.branch || '',
      Skill: info?.name || id,
      Category: info?.category || '',
      Difficulty: info?.difficulty || '',
    };
  });
  downloadCsv(rows, `skillbridge-skills-${new Date().toISOString().slice(0, 10)}.csv`);
}

export function exportAdminReportExcel(students, internships, skills, skillMap, rankFn) {
  const studentRows = (students || []).map((st) => {
    const ranked = rankFn(st.skills || [], internships, skillMap, st.branch);
    const best = ranked[0];
    return {
      Name: st.name || '',
      Email: st.email || '',
      Branch: st.branch || '',
      Year: st.year || '',
      College: st.college || '',
      CGPA: Number(st.cgpa) || 0,
      'Target Role': st.targetRole || '',
      'Skills Count': (st.skills || []).length,
      Skills: (st.skills || []).map((id) => getSkillDisplayName(id, skillMap)).join(', '),
      'Best Match Role': best ? `${best.internship.title} (${best.internship.company})` : '',
      'Best Match %': best ? best.score : 0,
      'Missing Core': best ? best.missingRequired.map((id) => getSkillDisplayName(id, skillMap)).join(', ') : '',
      'Sheet Synced': st.sheetSyncedAt || 'Never',
    };
  });

  const internshipRows = (internships || []).map((i) => ({
    ID: i.id,
    Title: i.title,
    Company: i.company,
    Track: i.track,
    Branches: (i.branches || []).join(', '),
    Mode: i.mode,
    Location: i.location,
    Duration: i.duration,
    Stipend: i.stipend,
    Active: i.isActive !== false ? 'Yes' : 'No',
    'Required Skills': (i.requiredSkills || []).map((id) => getSkillDisplayName(id, skillMap)).join(', '),
  }));

  const skillRows = (skills || []).map((s) => ({
    ID: s.id,
    Name: s.name,
    Category: s.category,
    Difficulty: s.difficulty,
    'Est. Hours': s.estHours,
    Resource: s.resourceTitle,
    URL: s.resourceUrl,
  }));

  return exportWorkbook(
    [
      { name: 'Students', rows: studentRows },
      { name: 'Internships', rows: internshipRows },
      { name: 'Skills Catalog', rows: skillRows },
    ],
    `skillbridge-admin-report-${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

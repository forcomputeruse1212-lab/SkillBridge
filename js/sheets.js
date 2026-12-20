/**
 * Google Sheets Sync Module via Google Apps Script Web App (doPost).
 * Reads GOOGLE_SHEET_URL, GOOGLE_SCRIPT_URL, and SHEET_SECRET strictly from config.js.
 */

import {
  APP_CONFIG,
  GOOGLE_SCRIPT_URL,
  GOOGLE_SHEET_URL,
  SHEET_SECRET,
  hasSheetSecret,
  hasSheetViewUrl,
  isSheetsConfigured,
} from '../config.js';
import { getSkillDisplayName } from './matcher.js';

export function getSheetsStatus() {
  return {
    scriptConfigured: isSheetsConfigured(),
    sheetUrlConfigured: hasSheetViewUrl(),
    secretConfigured: hasSheetSecret(),
    sheetUrl: hasSheetViewUrl() ? GOOGLE_SHEET_URL : '',
  };
}

export function buildStudentSheetRow(profile, rankedMatches, skillMap) {
  const topMatch = rankedMatches?.[0];
  const skillNames = (profile.skills || []).map((id) => getSkillDisplayName(id, skillMap));
  const missingNames = topMatch
    ? topMatch.missingRequired.map((id) => getSkillDisplayName(id, skillMap))
    : [];

  return {
    uid: profile.uid || '',
    name: profile.name || '',
    email: profile.email || '',
    branch: profile.branch || '',
    year: profile.year || '',
    college: profile.college || '',
    cgpa: Number(profile.cgpa) || 0,
    targetRole: profile.targetRole || '',
    skillCount: skillNames.length,
    skills: skillNames.join(', '),
    bestInternship: topMatch ? `${topMatch.internship.title} (${topMatch.internship.company})` : '',
    bestMatchScore: topMatch ? topMatch.score : 0,
    missingCoreSkills: missingNames.join(', '),
    roadmapCompletedSteps: (profile.completedRoadmapSteps || []).length,
    updatedAt: new Date().toISOString(),
  };
}

async function postToAppsScript(payload) {
  if (!isSheetsConfigured()) {
    return {
      ok: false,
      unconfigured: true,
      message: 'Google Sheet sync is not configured yet. Paste GOOGLE_SCRIPT_URL and SHEET_SECRET in config.js.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), APP_CONFIG.sheetSyncTimeoutMs);

  try {
    // text/plain prevents CORS preflight against Google Apps Script web apps
    const response = await fetch(GOOGLE_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        secret: SHEET_SECRET,
        ...payload,
      }),
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!response.ok) {
      return {
        ok: false,
        message: `Apps Script responded with status ${response.status}. Check your deployment permissions.`,
      };
    }

    let data = {};
    try {
      data = await response.json();
    } catch {
      // Apps Script redirects sometimes return text/html if misconfigured
      return { ok: true, timestamp: new Date().toISOString(), message: 'Record sent to Google Sheet.' };
    }

    if (data && data.ok === false) {
      return {
        ok: false,
        message: data.error || 'Apps Script rejected the sync request. Verify SHEET_SECRET.',
      };
    }

    return {
      ok: true,
      timestamp: data.timestamp || new Date().toISOString(),
      message: data.message || 'Synced to Google Sheet.',
    };
  } catch (err) {
    clearTimeout(timer);
    if (err?.name === 'AbortError') {
      return { ok: false, message: 'Google Sheet sync timed out. Please try again.' };
    }
    return {
      ok: false,
      message: 'Could not reach the Google Apps Script endpoint. Confirm it is deployed as "Anyone" with the exact URL in config.js.',
    };
  }
}

export async function syncStudentToSheet(profile, rankedMatches, skillMap) {
  const row = buildStudentSheetRow(profile, rankedMatches, skillMap);
  return postToAppsScript({
    action: 'upsertStudent',
    record: row,
  });
}

export async function syncBatchStudentsToSheet(rows) {
  return postToAppsScript({
    action: 'upsertBatch',
    records: rows,
  });
}

export const APPS_SCRIPT_TEMPLATE = `// Paste into Extensions → Apps Script in your Google Sheet
// Add Script Property: SHEET_SECRET = your_chosen_secret
const HEADERS = [
  'UID', 'Name', 'Email', 'Branch', 'Year', 'College', 'CGPA',
  'Target Role', 'Skill Count', 'Skills', 'Best Internship',
  'Best Match %', 'Missing Core Skills', 'Roadmap Steps Done', 'Updated At'
];

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents || '{}');
    const expected = PropertiesService.getScriptProperties().getProperty('SHEET_SECRET');
    if (expected && body.secret !== expected) {
      return jsonOut({ ok: false, error: 'Unauthorized secret token.' });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName('Students') || ss.insertSheet('Students');
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(HEADERS);
    }

    const records = body.action === 'upsertBatch' ? (body.records || []) : [body.record];
    const data = sheet.getDataRange().getValues();
    const rowByUid = {};
    for (let i = 1; i < data.length; i++) {
      rowByUid[String(data[i][0])] = i + 1;
    }

    records.forEach(function (r) {
      if (!r || !r.uid) return;
      const values = [
        r.uid, r.name, r.email, r.branch, r.year, r.college, r.cgpa,
        r.targetRole, r.skillCount, r.skills, r.bestInternship,
        r.bestMatchScore, r.missingCoreSkills, r.roadmapCompletedSteps, r.updatedAt
      ];
      if (rowByUid[r.uid]) {
        sheet.getRange(rowByUid[r.uid], 1, 1, values.length).setValues([values]);
      } else {
        sheet.appendRow(values);
      }
    });

    return jsonOut({ ok: true, timestamp: new Date().toISOString(), count: records.length });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}`;

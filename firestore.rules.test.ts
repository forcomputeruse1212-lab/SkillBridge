/**
 * Security Rules Verification Spec for SkillBridge Firestore Rules.
 * Run against the Firebase Local Emulator Suite when testing locally.
 * Covers all 12 adversarial payloads defined in security_spec.md.
 */

export const DIRTY_DOZEN_EXPECTATIONS = [
  { id: 1, name: 'Privilege Escalation on Create', collection: 'students', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Privilege Escalation on Update', collection: 'students', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Cross-Student Read', collection: 'students', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Cross-Student List Scrape', collection: 'students', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Identity Spoofing on Create', collection: 'students', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Shadow Field Injection', collection: 'students', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'ID Poisoning', collection: 'internships', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Array Flooding', collection: 'students', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Value Poisoning', collection: 'students', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Non-Admin Catalog Tamper', collection: 'internships', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Timestamp Forgery', collection: 'students', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Unverified Admin Email Spoof', collection: 'students', expected: 'PERMISSION_DENIED' },
];

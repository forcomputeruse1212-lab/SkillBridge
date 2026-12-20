/**
 * Pure Vanilla JS Skill-Gap Matching & Roadmap Generator Engine.
 * Weighted formula: 75% required core skills + 25% preferred bonus skills.
 */

export function buildSkillMap(skills) {
  const map = new Map();
  for (const s of skills || []) {
    map.set(s.id, s);
  }
  return map;
}

export function getSkillDisplayName(skillId, skillMap) {
  return skillMap.get(skillId)?.name || skillId;
}

export function analyzeInternshipMatch(studentSkills, internship, skillMap, studentBranch = '') {
  const userSet = new Set(studentSkills || []);
  const required = Array.isArray(internship.requiredSkills) ? internship.requiredSkills : [];
  const preferred = Array.isArray(internship.preferredSkills) ? internship.preferredSkills : [];

  const matchedRequired = required.filter((id) => userSet.has(id));
  const missingRequired = required.filter((id) => !userSet.has(id));
  const matchedPreferred = preferred.filter((id) => userSet.has(id));
  const missingPreferred = preferred.filter((id) => !userSet.has(id));

  const reqRatio = required.length > 0 ? matchedRequired.length / required.length : 1;
  const prefRatio = preferred.length > 0 ? matchedPreferred.length / preferred.length : 1;
  const score =
    preferred.length > 0
      ? Math.round(reqRatio * 75 + prefRatio * 25)
      : Math.round(reqRatio * 100);

  const branchFit =
    !studentBranch || !Array.isArray(internship.branches) || internship.branches.includes(studentBranch);

  let tier = 'Needs focus';
  let tone = 'low';
  if (score >= 75) {
    tier = 'Ready to apply';
    tone = 'high';
  } else if (score >= 45) {
    tier = 'Almost ready';
    tone = 'mid';
  }

  const estGapHours = [...missingRequired, ...missingPreferred].reduce((sum, id) => {
    const info = skillMap.get(id);
    return sum + (Number(info?.estHours) || 14);
  }, 0);

  return {
    internship,
    score,
    tier,
    tone,
    branchFit,
    matchedRequired,
    missingRequired,
    matchedPreferred,
    missingPreferred,
    totalMatched: matchedRequired.length + matchedPreferred.length,
    totalRequired: required.length,
    totalPreferred: preferred.length,
    estGapHours,
  };
}

export function rankInternships(studentSkills, internships, skillMap, studentBranch = '') {
  return (internships || [])
    .filter((i) => i.isActive !== false)
    .map((internship) => analyzeInternshipMatch(studentSkills, internship, skillMap, studentBranch))
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (Number(b.branchFit) !== Number(a.branchFit)) return Number(b.branchFit) - Number(a.branchFit);
      return a.missingRequired.length - b.missingRequired.length;
    });
}

/**
 * Builds a structured week-by-week learning roadmap from missing skills.
 * Core required gaps appear first (ordered Beginner -> Intermediate -> Advanced),
 * followed by preferred bonus skills, capped nicely into 10-16 hour weekly sprints.
 */
export function generateLearningRoadmap(matchResult, skillMap, completedIds = []) {
  if (!matchResult) {
    return { steps: [], totalHours: 0, completedHours: 0, totalWeeks: 0, completionPct: 0 };
  }

  const difficultyRank = { Beginner: 1, Intermediate: 2, Advanced: 3 };
  const completedSet = new Set(completedIds || []);

  const toStep = (skillId, priority) => {
    const info = skillMap.get(skillId) || {
      id: skillId,
      name: skillId,
      category: 'Core CS',
      difficulty: 'Intermediate',
      estHours: 14,
      resourceTitle: 'Official Documentation',
      resourceUrl: '',
      description: 'Review fundamentals, build a mini-project, and document your code.',
    };
    const stepId = `${matchResult.internship.id}__${skillId}`;
    return {
      stepId,
      skillId,
      name: info.name,
      category: info.category,
      difficulty: info.difficulty,
      estHours: Number(info.estHours) || 14,
      priority,
      resourceTitle: info.resourceTitle || 'Official Documentation',
      resourceUrl: info.resourceUrl || '',
      description: info.description || '',
      completed: completedSet.has(stepId),
    };
  };

  const coreSteps = matchResult.missingRequired
    .map((id) => toStep(id, 'Core Required'))
    .sort((a, b) => (difficultyRank[a.difficulty] || 2) - (difficultyRank[b.difficulty] || 2));

  const bonusSteps = matchResult.missingPreferred
    .map((id) => toStep(id, 'Preferred Bonus'))
    .sort((a, b) => (difficultyRank[a.difficulty] || 2) - (difficultyRank[b.difficulty] || 2));

  const combined = [...coreSteps, ...bonusSteps];

  // Assign realistic week buckets (~14 study hours per week)
  let currentWeek = 1;
  let weekHours = 0;
  const steps = combined.map((step) => {
    if (weekHours > 0 && weekHours + step.estHours > 26) {
      currentWeek += 1;
      weekHours = 0;
    }
    const startWeek = currentWeek;
    weekHours += step.estHours;
    if (step.estHours >= 24) {
      currentWeek += 1;
      weekHours = 0;
    }
    return { ...step, weekLabel: `Week ${startWeek}` };
  });

  // Add final capstone milestone if any gaps exist
  if (steps.length > 0) {
    const capWeek = currentWeek + (weekHours > 0 ? 1 : 0);
    const capId = `${matchResult.internship.id}__capstone`;
    steps.push({
      stepId: capId,
      skillId: 'capstone',
      name: `Capstone Project for ${matchResult.internship.title}`,
      category: 'Portfolio Build',
      difficulty: 'Intermediate',
      estHours: 12,
      priority: 'Final Milestone',
      resourceTitle: 'Publish repository & README on GitHub',
      resourceUrl: 'https://docs.github.com/en/get-started',
      description: `Combine your newly learned skills into a clean, documented project tailored to ${matchResult.internship.company}.`,
      completed: completedSet.has(capId),
      weekLabel: `Week ${capWeek}`,
    });
  }

  const totalHours = steps.reduce((sum, s) => sum + s.estHours, 0);
  const completedHours = steps.filter((s) => s.completed).reduce((sum, s) => sum + s.estHours, 0);
  const completedCount = steps.filter((s) => s.completed).length;
  const completionPct = steps.length > 0 ? Math.round((completedCount / steps.length) * 100) : 100;

  return {
    steps,
    totalHours,
    completedHours,
    completedCount,
    totalSteps: steps.length,
    totalWeeks: steps.length > 0 ? Number(steps[steps.length - 1].weekLabel.replace('Week ', '')) : 0,
    completionPct,
  };
}

export function computeAdminAnalytics(students, internships, skills) {
  const skillMap = buildSkillMap(skills);
  const branchCounts = { CSE: 0, IT: 0, ECE: 0, EEE: 0, MECH: 0, OTHER: 0 };
  const readinessCounts = { 'Ready (75%+)': 0, 'Almost (45-74%)': 0, 'Needs Focus (<45%)': 0 };
  const gapFrequency = new Map();

  let bestScoreSum = 0;

  for (const st of students || []) {
    const branch = branchCounts[st.branch] !== undefined ? st.branch : 'OTHER';
    branchCounts[branch] += 1;

    const ranked = rankInternships(st.skills || [], internships, skillMap, st.branch);
    const best = ranked[0];
    const score = best?.score || 0;
    bestScoreSum += score;

    if (score >= 75) readinessCounts['Ready (75%+)'] += 1;
    else if (score >= 45) readinessCounts['Almost (45-74%)'] += 1;
    else readinessCounts['Needs Focus (<45%)'] += 1;

    // Count top missing required skills against each student's best-fit 2 internships
    const seenForStudent = new Set();
    for (const match of ranked.slice(0, 2)) {
      for (const skillId of match.missingRequired) {
        if (!seenForStudent.has(skillId)) {
          seenForStudent.add(skillId);
          gapFrequency.set(skillId, (gapFrequency.get(skillId) || 0) + 1);
        }
      }
    }
  }

  const topGaps = [...gapFrequency.entries()]
    .map(([id, count]) => ({
      id,
      name: getSkillDisplayName(id, skillMap),
      count,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const avgBestMatch =
    students.length > 0 ? Math.round(bestScoreSum / students.length) : 0;

  return {
    totalStudents: students.length,
    avgBestMatch,
    activeInternships: internships.filter((i) => i.isActive !== false).length,
    totalSkills: skills.length,
    branchCounts,
    readinessCounts,
    topGaps,
  };
}

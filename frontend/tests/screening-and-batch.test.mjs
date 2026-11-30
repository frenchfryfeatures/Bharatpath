// Screening answers and Saathi's sequential "Apply to selected jobs".
// Runs the web and the mobile copy of each module: they must stay the same text.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(path) {
  const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8');
  const context = {exports: {}, Map, Set, Promise};
  vm.runInNewContext(ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText, context);
  return context.exports;
}

test('web and mobile carry the same screening and batch logic', () => {
  for (const [web, mobile] of [['../features/jobs/screening.ts', '../../mobile-app/utils/screening.ts'], ['../features/jobs/apply-batch.ts', '../../mobile-app/utils/applyBatch.ts']]) {
    assert.equal(fs.readFileSync(new URL(web, import.meta.url), 'utf8'), fs.readFileSync(new URL(mobile, import.meta.url), 'utf8'));
  }
});

const QUESTIONS = [
  {id: 'shifts', question: 'Rotational shifts?', type: 'YES_NO', options: ['Yes', 'No'], mandatory: true},
  {id: 'tools', question: 'Tools?', type: 'MULTIPLE_CHOICE', options: ['Excel', 'Tally', 'SAP'], mandatory: false},
  {id: 'project', question: 'A project?', type: 'LONG_ANSWER', options: [], mandatory: false},
];

for (const [platform, screeningPath, batchPath] of [
  ['web', '../features/jobs/screening.ts', '../features/jobs/apply-batch.ts'],
  ['mobile', '../../mobile-app/utils/screening.ts', '../../mobile-app/utils/applyBatch.ts'],
]) {
  const S = load(screeningPath);
  const B = load(batchPath);

  test(`${platform}: a required question blocks, optional ones may be skipped`, () => {
    assert.deepEqual({...S.screeningProblems(QUESTIONS, {})}, {shifts: 'required'});
    assert.deepEqual({...S.screeningProblems(QUESTIONS, {shifts: '  '})}, {shifts: 'required'});
    assert.deepEqual({...S.screeningProblems(QUESTIONS, {shifts: 'No', tools: [], project: null})}, {});
    assert.equal(S.answerProblem(QUESTIONS[0], 'Maybe'), 'not_an_option');
    assert.equal(S.answerProblem(QUESTIONS[1], ['Excel', 'Oracle']), 'not_an_option');
    assert.equal(S.answerProblem(QUESTIONS[1], 'Excel'), 'expects_list');
    assert.equal(S.answerProblem(QUESTIONS[2], 'x'.repeat(3001)), 'too_long');
    assert.equal(S.answerProblem({...QUESTIONS[2], type: 'NUMERIC'}, '4.5'), null);
    assert.equal(S.answerProblem({...QUESTIONS[2], type: 'NUMERIC'}, 'four'), 'not_a_number');
  });

  test(`${platform}: an unanswered required question reads as still to answer, not skipped`, () => {
    assert.equal(S.describeAnswer(null), 'Skipped');
    assert.equal(S.describeAnswer(null, true), 'Not answered yet');
    assert.equal(S.describeAnswer(['Morning', 'Night'], true), 'Morning, Night');
  });

  test(`${platform}: the submission names every question, skipped ones as null`, () => {
    const body = S.toSubmission({version: 'v1', questions: QUESTIONS}, {shifts: ' Yes ', tools: ['SAP', ' ']});
    assert.equal(body.version, 'v1');
    assert.deepEqual(JSON.parse(JSON.stringify(body.answers)), [
      {question_id: 'shifts', value: 'Yes'},
      {question_id: 'tools', value: ['SAP']},
      {question_id: 'project', value: null},
    ]);
  });

  test(`${platform}: edited questions keep the answers that still fit`, () => {
    const after = [
      {...QUESTIONS[0], question: 'Night shifts?'},
      {...QUESTIONS[1], options: ['Excel', 'SAP']},
      {id: 'notice', question: 'Notice period?', type: 'SHORT_ANSWER', options: [], mandatory: true},
    ];
    const {answers, changed} = S.carryOverAnswers(QUESTIONS, after, {shifts: 'Yes', tools: ['Tally', 'SAP'], project: 'Built a thing'});
    assert.deepEqual(JSON.parse(JSON.stringify(answers)), {shifts: 'Yes', tools: ['SAP']});
    assert.deepEqual([...changed].sort(), ['notice', 'shifts', 'tools']);
    // A type change drops the answer rather than reinterpreting it.
    const retyped = S.carryOverAnswers(QUESTIONS, [{...QUESTIONS[0], type: 'SHORT_ANSWER', options: []}], {shifts: 'Yes'});
    assert.deepEqual({...retyped.answers}, {});
  });

  // --- the batch -----------------------------------------------------------
  const JOBS = [
    {id: 'a', title: 'Accounts Assistant', employerName: 'Acme'},
    {id: 'b', title: 'Data Analyst', employerName: 'Beta'},
    {id: 'c', title: 'Clerk', employerName: 'Gamma'},
  ];

  function fakeServer(jobs) {
    const applications = new Map();
    const calls = [];
    const err = (code, status) => Object.assign(new Error(code), {code, status});
    return {
      calls,
      applications,
      deps: {
        async loadJob(id) {
          const job = jobs[id];
          if (!job || job.closed) throw err('job_not_found', 404);
          return {applicationStage: applications.get(id) ?? null, eligibility: 'ELIGIBLE', external: false, screening: job.screening, ...job.state};
        },
        async apply(id, submission) {
          calls.push({id, submission: submission && JSON.parse(JSON.stringify(submission))});
          const job = jobs[id];
          if (!job || job.closed) throw err('job_not_found', 404);
          if (job.failNext) { const f = job.failNext; job.failNext = null; if (f.acceptFirst) applications.set(id, 'SUBMITTED'); throw err(f.code, f.status); }
          if (applications.has(id)) return; // 200: the same application
          if (job.screening.questions.length) {
            if (!submission || submission.version !== job.screening.version) throw err('screening_questions_changed', 409);
            const problems = S.screeningProblems(job.screening.questions, Object.fromEntries(submission.answers.map((a) => [a.question_id, a.value])));
            if (Object.keys(problems).length) throw Object.assign(err('screening_answers_invalid', 422), {params: {problems}});
          }
          applications.set(id, 'SUBMITTED');
        },
        classify(error) {
          if (error.code === 'job_not_found') return {kind: 'closed'};
          if (error.code === 'screening_questions_changed') return {kind: 'questions_changed'};
          if (error.code === 'screening_answers_invalid') return {kind: 'answers_invalid', problems: error.params.problems};
          if (error.code === 'eligibility_below_threshold') return {kind: 'not_eligible'};
          return {kind: 'failed', message: 'Network error', retryable: true};
        },
        toSubmission: S.toSubmission,
        carryOver: S.carryOverAnswers,
      },
    };
  }

  const NONE = {version: 'v0', questions: []};

  test(`${platform}: three selected jobs are applied in order, the second through its questions`, async () => {
    const server = fakeServer({a: {screening: NONE}, b: {screening: {version: 'v1', questions: QUESTIONS}}, c: {screening: NONE}});
    const asked = [];
    const events = [];
    const deps = {...server.deps, async collectAnswers(request) {
      asked.push(request.job.id);
      // The candidate's own selections, one question at a time in the UI.
      return {kind: 'submit', answers: {shifts: 'Yes', tools: ['Excel']}};
    }};
    const outcomes = await B.runBatch(JOBS, deps, {
      onStart: (p) => events.push(`start ${p.index + 1}/${p.total} ${p.job.id}`),
      onOutcome: (p, o) => events.push(B.outcomeText(p.job, o)),
    });
    assert.deepEqual(events, [
      'start 1/3 a', 'Applied to Accounts Assistant at Acme.',
      'start 2/3 b', 'Applied to Data Analyst at Beta.',
      'start 3/3 c', 'Applied to Clerk at Gamma.',
    ]);
    assert.deepEqual(asked, ['b']);
    assert.deepEqual(server.calls.map((c) => c.id), ['a', 'b', 'c']);
    assert.equal(server.calls[0].submission, null);
    assert.deepEqual(server.calls[1].submission.answers[0], {question_id: 'shifts', value: 'Yes'});
    assert.equal(B.summarize(JOBS, outcomes).applied.length, 3);
  });

  test(`${platform}: skipping a job, a closed job and a duplicate each get their own outcome`, async () => {
    const server = fakeServer({a: {screening: NONE, closed: true}, b: {screening: {version: 'v1', questions: QUESTIONS}}, c: {screening: NONE}});
    server.applications.set('c', 'VIEWED');
    const deps = {...server.deps, collectAnswers: async () => ({kind: 'skip'})};
    const outcomes = await B.runBatch(JOBS, deps);
    assert.equal(outcomes.a.kind, 'closed');
    assert.equal(outcomes.b.kind, 'skipped');
    assert.equal(outcomes.c.kind, 'already_applied');
    assert.deepEqual(server.calls, []); // nothing was sent for any of them
    const summary = B.summarize(JOBS, outcomes);
    assert.deepEqual([...summary.skipped.map((j) => j.id)], ['b']);
    assert.deepEqual([...summary.notApplied.map((j) => j.id)], ['a', 'c']);
  });

  test(`${platform}: answers the server refuses are asked again, never sent unchanged`, async () => {
    const server = fakeServer({b: {screening: {version: 'v1', questions: QUESTIONS}}});
    const requests = [];
    const deps = {...server.deps, async collectAnswers(request) {
      requests.push(request);
      return {kind: 'submit', answers: requests.length === 1 ? {tools: ['Excel']} : {shifts: 'No', tools: ['Excel']}};
    }};
    const outcome = await B.processJob(JOBS[1], deps);
    assert.equal(outcome.kind, 'applied');
    assert.equal(requests[1].reason, 'answers_invalid');
    assert.deepEqual([...requests[1].highlight], ['shifts']);
    assert.equal(server.applications.size, 1);
  });

  test(`${platform}: questions edited mid-answer are shown again with compatible answers kept`, async () => {
    const jobs = {b: {screening: {version: 'v1', questions: QUESTIONS}}};
    const server = fakeServer(jobs);
    const requests = [];
    const deps = {...server.deps, async collectAnswers(request) {
      requests.push(JSON.parse(JSON.stringify(request)));
      if (requests.length === 1) {
        // While the candidate answers, the employer rewords a question.
        jobs.b.screening = {version: 'v2', questions: [{...QUESTIONS[0], question: 'Night shifts?'}, QUESTIONS[1]]};
        return {kind: 'submit', answers: {shifts: 'Yes', tools: ['SAP']}};
      }
      return {kind: 'submit', answers: request.answers};
    }};
    const outcome = await B.processJob(JOBS[1], deps);
    assert.equal(outcome.kind, 'applied');
    assert.equal(requests[1].reason, 'questions_changed');
    assert.deepEqual(requests[1].answers, {shifts: 'Yes', tools: ['SAP']});
    assert.deepEqual(requests[1].highlight, ['shifts']);
    assert.equal(server.calls.at(-1).submission.version, 'v2');
  });

  test(`${platform}: a timed-out apply that went through is retried safely, with no second application`, async () => {
    const server = fakeServer({a: {screening: NONE, failNext: {code: 'timeout', status: 0, acceptFirst: true}}, c: {screening: NONE}});
    const deps = {...server.deps, collectAnswers: async () => ({kind: 'skip'})};
    const jobs = [JOBS[0], JOBS[2]];
    let outcomes = await B.runBatch(jobs, deps);
    assert.equal(outcomes.a.kind, 'failed');
    assert.equal(outcomes.a.retryable, true);
    assert.equal(outcomes.c.kind, 'applied'); // the batch carried on
    const sent = server.calls.length;
    // The retry finds the application the timed-out request filed: applied.
    outcomes = await B.runBatch(jobs, deps, {settled: outcomes});
    assert.equal(outcomes.a.kind, 'applied');
    assert.equal(server.calls.length, sent); // nothing sent again
    assert.equal(server.applications.size, 2);
  });

  test(`${platform}: an interrupted batch recovers what the server confirmed before resuming`, async () => {
    const server = fakeServer({a: {screening: NONE}, b: {screening: NONE}, c: {screening: NONE, closed: true}});
    server.applications.set('b', 'SUBMITTED'); // went through as the app was closed
    const recovered = await B.recoverBatch(JOBS, {a: {kind: 'applied'}}, server.deps.loadJob);
    assert.equal(recovered.a.kind, 'applied');
    assert.equal(recovered.b.kind, 'applied');
    assert.equal(recovered.c, undefined); // unknown stays unknown, to resume
    assert.deepEqual(server.calls, []);
    const deps = {...server.deps, collectAnswers: async () => ({kind: 'skip'})};
    const resumed = await B.runBatch(JOBS, deps, {settled: recovered});
    // Only the unsettled job is looked at again; the closed one sends nothing.
    assert.equal(resumed.c.kind, 'closed');
    assert.equal(resumed.a.kind, 'applied');
    assert.deepEqual(server.calls, []);
  });
}

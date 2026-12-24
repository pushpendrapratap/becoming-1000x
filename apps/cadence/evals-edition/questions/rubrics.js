// How to grade a spoken explanation. One entry per chapter, starting at index 1; the 13th is the final test.
// Each has three ideas to check separately and one new situation to apply them to.
// Columns: skill, assessment criterion, question to ask when the idea is missing.
const rubrics = [
  null,
  [
    [
      'Diagnose',
      'Inspect real booking traces to identify where the date error arises.',
      'Where in an actual booking trace would you look to locate the first wrong date?',
    ],
    [
      'Measure',
      'Count wrong dates or compare dates against known correct answers to measure errors.',
      'How would you calculate the date error rate, and what tells you a date is correct?',
    ],
    [
      'Verify a fix',
      'Change the responsible component and retest the fix.',
      'Suppose parsing caused the error. What would you change and how would you verify it?',
    ],
    [
      'Apply the loop',
      'Compare error rates specifically on international requests before and after the change.',
      'Overall date accuracy improved, but overseas customers still complain. What comparison could reveal the hidden regression?',
    ],
  ],
  [
    [
      'Evidence supply',
      'Check whether the current policy was present in the retrieved passages.',
      'What would you inspect before blaming the model for citing the old policy?',
    ],
    [
      'Controlled replay',
      'Run the same request with verified current policy context.',
      'Describe a replay that changes the evidence while holding the rest of the request fixed.',
    ],
    [
      'Interpretation',
      'Explain that persistent mistakes with good context implicate generation or recovery implicates retrieval.',
      'What would it mean if the exact same generator answered correctly after your swap?',
    ],
    [
      'Apply the distinction',
      'Check whether the generator uses the current evidence correctly or follows conflicting older context.',
      'Both policies were retrieved, and the current one is clearly dated. What would you check in the generator’s behavior?',
    ],
  ],
  [
    [
      'Represent',
      'Use one row per trace with separate indicators for each failure type.',
      'Describe your table. What does a row represent and what does a column represent?',
    ],
    [
      'Co-occurrence',
      'Record both missing budget and tone failures on the same trace.',
      'A search ignores the budget and the reply is rude. Which cells would you mark?',
    ],
    [
      'Prevalence',
      'Divide the number of traces with each failure by the number of eligible traces.',
      'For the tone column, describe both the numerator and denominator of your estimate.',
    ],
    [
      'Sampling bias',
      'First-error labeling hides later tone issues, so check all failures on a comparable sample.',
      'You only labeled the first error. Why might tone appear better than it is, and how would you check?',
    ],
  ],
  [
    [
      'Independent evidence',
      'Start from independent labels or separately recorded rationales before discussion.',
      'What must reviewers do before hearing each other’s reasoning?',
    ],
    [
      'Clarify the boundary',
      'Refine the ambiguous rule with a concrete example or a decision rule.',
      'What exact distinction would you add to the rubric for investor emails?',
    ],
    [
      'Check alignment',
      'Have reviewers independently label new examples and remeasure agreement.',
      'How would you test whether your revised rubric works beyond the meeting?',
    ],
    [
      'Chance agreement',
      'Explain how the dominant class inflates agreement by chance and propose a metric that corrects for chance, such as Cohen’s kappa.',
      'Two reviewers almost always choose Pass. Why might they agree 94% of the time by luck, and how would you adjust for that?',
    ],
  ],
  [
    [
      'Human reference',
      'Obtain human judgments on a representative independent sample to check the judge.',
      'What examples and whose labels would you use to audit that 92%?',
    ],
    [
      'Two error directions',
      'Examine both missed true passes and false passes, or measure both sensitivity and specificity.',
      'What mistakes can the judge make on real passes and on real failures?',
    ],
    [
      'Release uncertainty',
      'Account for judge errors and uncertainty or instability before comparing estimated quality to a release target.',
      'What would make your corrected estimate too uncertain to use for a release decision?',
    ],
    [
      'Check the denominator',
      'Sensitivity plus specificity minus one is zero, so the corrected estimate is undefined or uninformative.',
      'Sensitivity and specificity are each 50%. Why can’t you trust a corrected pass rate, even on a million traces?',
    ],
  ],
  [
    [
      'User behavior',
      'Give the simulator a concrete travel goal and constraints or rules for revealing them.',
      'What does your simulated traveler want and when do they reveal a constraint?',
    ],
    [
      'Outcome',
      'Specify an observable success condition and a stopping rule.',
      'How will the simulation stop and what counts as success?',
    ],
    [
      'Reality check',
      'Compare simulated behavior or failures against real conversations.',
      'Which patterns would you compare to actual travelers before trusting your simulation?',
    ],
    [
      'Preserve history',
      'Replay the conversation starting from the date correction to see if it is remembered later.',
      'Can a test containing only the final message check whether a bot remembers a date change four turns earlier? Explain your test.',
    ],
  ],
  [
    [
      'Control',
      'Keep the query and model fixed while replacing the retrieved context.',
      'Which parts of the run must be identical to isolate the role of context?',
    ],
    [
      'Trusted evidence',
      'Supply verified relevant evidence that contains the answer.',
      'What must be true about the replacement context?',
    ],
    [
      'Interpretation',
      'Recovery implicates retrieval or context composition, while a persistent error suggests checking generation or the reference.',
      'Explain what recovery suggests and what to investigate if the answer is still wrong.',
    ],
    [
      'Ranking effect',
      'Change only the order of the same passages. Keep the question, prompt and model identical so position is the only variable.',
      'You suspect the model overlooks evidence near the end. What would you vary in a controlled experiment, and what must remain unchanged?',
    ],
  ],
  [
    [
      'Reconstruct',
      'Inspect the trace across tool selection, arguments, execution or result handling.',
      'What evidence would you reconstruct from the request through the result?',
    ],
    [
      'First failure',
      'Identify wrong tool selection as the first failure, separating downstream symptoms.',
      'Which failure gets primary blame, and why avoid counting every consequence as a root cause?',
    ],
    [
      'Retest',
      'Correct the earliest error and rerun to check for independent downstream failures.',
      'What would you replay after correcting selection, and what else might still fail?',
    ],
    [
      'Different failure stage',
      'Identify output handling because the calendar returned the correct refusal but the model ignored it.',
      'The right tool and arguments return “unavailable.” The bot says “confirmed.” Which stage failed, and why?',
    ],
  ],
  [
    [
      'Evidence',
      'Inspect the complaint trace and confirm or estimate the scope of the failure.',
      'What would you check in the logs and how would you tell if this is common?',
    ],
    [
      'Prevent recurrence',
      'Make a reproducible regression test with an expected outcome and gate the fix.',
      'Turn the complaint into a test. What exactly blocks the next release?',
    ],
    [
      'Live validation',
      'Monitor production after deployment for recurrence or side effects.',
      'What would you monitor after rollout to catch regressions or new failures?',
    ],
    [
      'Timing',
      'Use a synchronous check before delivery because an asynchronous alert is too late.',
      'The agent must never display private data. Why is a nightly scan insufficient and where would you put the control?',
    ],
  ],
  [
    [
      'Evidence in context',
      'Show the request or customer context alongside the property evidence and generated draft.',
      'Which source material would you put next to the draft so reviewers can check it?',
    ],
    [
      'Fast decision',
      'Provide a clear criterion and a quick verdict or reason capture.',
      'What controls let a reviewer make a consistent decision without losing context?',
    ],
    [
      'Revisions',
      'Allow reviewers to revisit or change earlier judgments as criteria evolve.',
      'If the rubric changes midway through a session, how can reviewers repair earlier decisions?',
    ],
    [
      'Bulk review',
      'Inspect diverse or boundary examples to verify the same failure before applying a bulk label.',
      'A cluster of investor emails looks identical at first glance. What do you check before tagging them all?',
    ],
  ],
  [
    [
      'Audit analysis',
      'Inspect the assistant’s code, joins, denominators or underlying examples.',
      'What calculation or raw evidence would you inspect before accepting the chart?',
    ],
    [
      'Confounding',
      'Name a plausible third factor such as task difficulty, user mix or model version.',
      'What could make both length and failure rate rise without length causing the failure?',
    ],
    [
      'Test causality',
      'Compare matched groups or run a controlled intervention before making a causal claim.',
      'Design a comparison that separates conversation length from the alternative explanation.',
    ],
    [
      'Reverse causation',
      'An earlier failure can cause extra turns, so compare the timing of failure and later turns.',
      'Could the arrow run the other way? Explain how a failure could lengthen a session and how to check that.',
    ],
  ],
  [
    [
      'Fix quality first',
      'Make the required field explicit or validate it and add a regression check.',
      'What cheap change targets the missing field and how would you guard against its return?',
    ],
    [
      'Optimize cost',
      'Try a specific cost intervention such as prefix reuse or calibrated routing.',
      'Name a concrete cost intervention suited to repeated requests and explain where the saving comes from.',
    ],
    [
      'Stop rule',
      'Define a measurable quality or latency threshold that stops or rolls back the change.',
      'Name a concrete signal that would make you roll back even if average cost falls.',
    ],
    [
      'Tail risk',
      'Escalated requests run the cheap and expensive models sequentially, so inspect tail or escalated latency.',
      'A cascade cuts average cost but some users wait longer. Explain why and what latency metric to inspect.',
    ],
  ],
  [
    [
      'Discover',
      'Inspect representative user traces and define concrete failures relative to a user goal.',
      'How would you turn the user outcome into a failure taxonomy using actual traffic?',
    ],
    [
      'Validate measurement',
      'Check automated evaluations against independent human judgments or held-out labeled examples.',
      'Before relying on automated gates, what evidence would establish that their judgments are credible?',
    ],
    [
      'Close the loop',
      'Test a fix against a baseline and monitor live behavior or feed new failures into regression tests.',
      'How do you test the change, release it safely and learn from errors after launch?',
    ],
    [
      'Final release call',
      'Investigate the affected group separately and gate or roll back if its quality fails the target.',
      'The overall rate improved but one customer group regressed. What would you compare and what would change your release decision?',
    ],
  ],
]

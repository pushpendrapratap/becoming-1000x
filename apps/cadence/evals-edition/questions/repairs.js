// Follow-up questions after a wrong multiple-choice answer, in the order of tests.js.
// One entry per chapter, starting at index 1; the 13th is the final test.
// Columns: question, what a good answer contains.
const repairs = [
  null,
  [
    [
      'A billing agent has unexplained complaints. What evidence would you inspect before editing its prompt?',
      'Inspect real traces or requests and responses to discover failure patterns.',
    ],
    [
      'Your team wants fewer than 60 words. How would you make this clear to the model?',
      'Tell the model to stay under 60 words or equivalently to use at most 59 words.',
    ],
    [
      'Accuracy rises overall after a rewrite. How would you check for regressions specifically on forwarded mail?',
      'Compare the forwarded-mail slice before and after.',
    ],
  ],
  [
    [
      'The user asks “what about Tuesday?” Which messages must the model see?',
      'Include the earlier exchange that gives meaning to Tuesday.',
    ],
    [
      'Two paraphrases are equally accurate. What should replace exact match?',
      'Check required facts, meaning or coverage against a rubric.',
    ],
    [
      'How would you fairly compare two prompts on the same task?',
      'Use matched inputs and compare the two outputs on the same criterion.',
    ],
  ],
  [
    [
      'A requested wheelchair-accessibility filter vanishes. Give me a useful open code.',
      'State that the query dropped the accessibility condition or returned inaccessible results.',
    ],
    [
      'Several traces lose different filters. How could you turn the notes into a reusable category?',
      'Group related observations under a common failure type like missing constraints.',
    ],
    [
      'What data would reveal tone failures hidden by earlier errors?',
      'Label all failures or tone specifically on representative traces.',
    ],
  ],
  [
    [
      'Reviewers agreed after seeing each other’s labels. How would you test the rubric independently?',
      'Have reviewers label fresh cases separately before discussing.',
    ],
    [
      'Observed agreement is 90%, chance agreement 80%. Explain how you would correct for chance.',
      'Subtract chance from observed and divide by one minus chance, yielding 0.5 or 50 percent.',
    ],
    [
      'Why is dropping every partially labeled item wasteful, and which agreement measure can handle missing ratings?',
      'Krippendorff’s alpha can use overlapping ratings despite missing labels.',
    ],
  ],
  [
    [
      'A response has a strict schema and a politeness requirement. How would you test each?',
      'Use code or a parser for structure and a validated judge or humans for politeness.',
    ],
    [
      'Why can’t a test set used to tune a prompt certify the final judge?',
      'Repeated tuning contaminates the estimate, so use fresh held-out data.',
    ],
    [
      'Specificity is perfect and sensitivity is 80%. Why would the observed pass rate be too low?',
      'The judge misses true passes without creating false passes.',
    ],
  ],
  [
    [
      'Every reply sounds polite but the refund never happens. What outcome would you label?',
      'Label whether the session actually completed the refund.',
    ],
    [
      'Why can a context-free final turn miss a forgotten preference?',
      'Earlier context contains the constraint needed to recognize the violation.',
    ],
    [
      'If one query reproduces a policy mistake, why keep a one-turn test?',
      'It isolates the bug with less cost or complexity because history is unnecessary.',
    ],
  ],
  [
    [
      'Three relevant hits are returned among six results. There are twelve relevant items. Explain the two denominators.',
      'Precision divides by the six returned and recall by all twelve relevant items.',
    ],
    [
      'The first useful result is second. How much reciprocal rank does it contribute and why?',
      'Reciprocal rank is one divided by two, or one half.',
    ],
    [
      'Why would you prefer normalized discounted gain for graded results?',
      'It weights relevance by position, rewarding stronger evidence earlier.',
    ],
  ],
  [
    [
      'A correct calendar tool gets a customer ID where a staff ID belongs. Which part needs repair?',
      'Fix argument generation or field mapping.',
    ],
    [
      'An API reports failure but the bot announces success. What should the trace show?',
      'The tool returned failure correctly and the agent mishandled the result.',
    ],
    [
      'How do you compare the risk of two transitions with very different traffic?',
      'Divide failures by visits separately for each transition.',
    ],
  ],
  [
    [
      'A fixed recipient bug keeps returning. How do you catch it before a deployment?',
      'Run a reproducible regression test in CI.',
    ],
    [
      'What must happen before a sensitive answer reaches the user?',
      'Run an inline guardrail and block unsafe output before display.',
    ],
    [
      'How should a verified new failure change your golden set?',
      'Add a representative regression example with an expected result.',
    ],
  ],
  [
    [
      'The rubric changes halfway through labeling. What should happen to old decisions?',
      'Revisit affected labels under the revised criterion.',
    ],
    [
      'You sampled only errors. Why can’t you estimate overall prevalence directly?',
      'Targeted selection biases the sample, so estimate prevalence on representative data.',
    ],
    [
      'Similar wording may conceal different mistakes. How would you check a bulk label?',
      'Inspect varied examples or exceptions for the same failure.',
    ],
  ],
  [
    [
      'A cluster name sounds convincing. What checks make it trustworthy?',
      'Read real examples and validate a testable rule on other samples.',
    ],
    [
      'Quartiles are 2 and 6. Show how you obtain the upper outlier fence.',
      'Add one and a half times an interquartile range of four to six, giving twelve.',
    ],
    [
      'How can you find similar failures that share no exact wording?',
      'Use semantic similarity or embeddings, then inspect candidates.',
    ],
  ],
  [
    [
      'Where should you put changing customer details to improve prefix reuse?',
      'Keep the shared prefix first and variable fields later.',
    ],
    [
      'How would you validate a routing threshold before launch?',
      'Measure actual proxy quality or agreement on held-out examples at that threshold.',
    ],
    ['Why might escalated users experience worse latency?', 'They pay for two sequential calls.'],
  ],
  [
    [
      'How would you estimate downstream failures hidden by early stopping?',
      'Inspect all failures on a comparable representative sample.',
    ],
    [
      'At chance-level sensitivity and specificity, why won’t more unlabeled data help?',
      'The judge has no signal or the correction denominator is zero.',
    ],
    [
      'A context swap fixed the fee answer. What do you test next?',
      'Check source freshness, indexing or retrieval ranking.',
    ],
  ],
]

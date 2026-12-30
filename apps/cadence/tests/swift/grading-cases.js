// Prints [name, question, criterion, answer, expected] rows for GradingTests.swift. Run by grading.sh.
const fs = require('node:fs')
const path = require('node:path')
const read = (name) => fs.readFileSync(path.join(__dirname, '../../evals-edition/questions', name), 'utf8')
const { rubrics, repairs } = require('node:vm').runInNewContext(
  read('rubrics.js') + read('repairs.js') + ';({ rubrics, repairs })',
)
const rows = []
function pair(id, [q, c], yes, no) {
  rows.push([id, q, c, yes, 'yes'], [id, q, c, no, 'no'])
}
pair(
  'repair',
  repairs[1][1],
  'We have to be more specific in our prompt. We have to convey that it should be under 60 words instead of ambiguous brief.',
  'Tell it to ignore the 60-word limit and just be brief.',
)
pair(
  'rewrite',
  repairs[1][1],
  'My new instruction would be “Use at most 59 words.”',
  'Keep it vague. The team knows the limit.',
)
pair(
  'probe',
  [rubrics[5][1][2], rubrics[5][1][1]],
  'I would check false passes and false failures. I would measure sensitivity and specificity.',
  'I would only check false passes. False failures do not matter.',
)
const cases = [
  [
    'For overseas bookings only, how often did we get the day wrong on each version?',
    'Compare error rates before and after across all requests. Never split out international ones.',
  ],
  [
    'I’d see which of the two documents the reply actually follows. Does it obey the newer one?',
    'Only check whether both policies were retrieved. Ignore what the generator said.',
  ],
  [
    'An earlier mistake can mask rudeness. Reaudit the same conversations and flag every problem.',
    'First-error labeling hides later tone issues, so keep recording only the first error.',
  ],
  [
    'Two people who always say yes will usually match by luck here. Calculate Cohen’s kappa.',
    'Skewed labels, chance agreement, kappa.',
  ],
  [
    'The bottom of the fraction is one half plus one half less one. You cannot divide by zero.',
    'Sensitivity plus specificity minus one is zero so the corrected estimate is perfectly reliable.',
  ],
  [
    'Play back the conversation from the date revision through the final request to see if it remembers.',
    'Delete the earlier preference and only replay the later turn to test retention.',
  ],
  [
    'Shuffle those exact passages and rerun an otherwise identical request to see if the answer changes.',
    'Reorder the chunks and change the prompt and model at the same time.',
  ],
  [
    'It misread the result. The service said no but the assistant acted like it said yes.',
    'Output handling worked perfectly. The calendar returned the wrong refusal.',
  ],
  [
    'Block leaks inline on the way out. By tonight the customer would already have seen it.',
    'Only use an asynchronous alert after delivery. It is never too late.',
  ],
  [
    'Sample the oddballs as well as typical messages to see if the same thing actually went wrong.',
    'Skip inspecting diverse examples and apply a bulk label immediately.',
  ],
  [
    'A bad reply makes people ask again. Look for the mistake before the extra messages in the log.',
    'Extra turns always cause the earlier failure. No need to compare timing.',
  ],
  [
    'Some people wait for two calls back to back. Check the 99th percentile response time.',
    'Escalated requests run both models sequentially so inspect only average cost and ignore latency.',
  ],
  [
    'Check the harmed cohort against its own quality bar and hold the launch if it falls short.',
    'Release even if the affected group fails the target because the overall rate improved.',
  ],
]
cases.forEach(([yes, no], i) => {
  const [, c, q] = rubrics[i + 1][3]
  pair(String(i + 1), [q, c], yes, no)
})
pair(
  'extra-6',
  [rubrics[6][3][2], rubrics[6][3][1]],
  'No. I would include the whole chat where I switched to Tuesday, then check if the assistant still books Tuesday at the end.',
  'Yes, I would just send the last message. Previous messages are irrelevant.',
)
pair(
  'extra-repair',
  repairs[1][1],
  'Give it a hard ceiling of fifty-nine words.',
  'Ask for a minimum of sixty words.',
)
pair(
  'extra-7',
  [rubrics[7][3][2], rubrics[7][3][1]],
  'Move the relevant paragraph to the top and leave everything else alone.',
  'Change the document order and rewrite the question as well.',
)
pair(
  'basket',
  [
    'How do you test whether a cart keeps an earlier quantity edit after checkout?',
    'Apply a quantity change to an item, then check that checkout reflects that change.',
  ],
  'Change the number of apples to three and check that three appear on the checkout page.',
  'Skip editing the item and only open checkout to see if the quantity change was retained.',
)
console.log(JSON.stringify(rows))

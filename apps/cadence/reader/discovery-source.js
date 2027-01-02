// Make one offline practice activity from the chapter already loaded in the reader.
// Only quote imported data. New numerical cases state their assumptions separately.
'use strict'

const DiscoverySource = (() => {
  const short = (s, n = 180) => s.length <= n ? s : s.slice(0, n - 1).trimEnd() + '…'
  const step = (label, detail) => ({ label, detail })

  // The importer puts the right answer first. Vary its seat without changing the
  // edition or moving any of the choices when someone resumes an attempt.
  function choice(question, options, why, repair, feedback) {
    let seed = 0
    for (const char of question + options[0]) seed = (31 * seed + char.charCodeAt(0)) >>> 0
    const answer = seed % 3
    const order = options.slice(1)
    if (seed & 1) order.reverse()
    order.splice(answer, 0, options[0])
    const test = { question, options: order, answer, why, repair }
    if (feedback) test.feedback = order.map(option => feedback[options.indexOf(option)])
    return test
  }

  // An examiner receives only the teach-back prompt and the criteria, so together
  // they must say what was asked and what counts. The prompt is on screen before
  // the result is, so only the criteria name the right answer.
  const offered = test => ' The choices were ' + test.options.map(o => '“' + o + '”').join(', ') + '.'

  // An invented example that works even in an edition with no readable passages.
  function sample() {
    return {
      title: 'The print shop puzzle',
      practiceOnly: true,
      goal: 'Choose a tool to finish an order before the shop closes.',
      prerequisite: 'Add the time to set up the tool once, then the time for each card.',
      predict: choice(
        'Five identical cards to print. A stamp takes 3 s per card. A press takes 12 s to set up, then 1 s per card. Which finishes first?',
        ['Stamp', 'Press', 'Tie'],
        'Stamping takes 5 × 3 = 15 s. The press takes 12 + 5 = 17 s.',
        'Mark off the first 12 seconds. Four cards are already stamped when the press is ready.',
        ['Find the first order size where the press wins outright.',
          'During setup you could stamp four cards. See how many more the press needs to catch up.',
          'Each card saves 2 s on the press. Six savings of 2 s cover the setup exactly.'],
      ),
      visual: {
        kind: 'duel', variable: 'Cards', min: 1, max: 16, value: 5, step: 1, unit: 's',
        labels: ['Stamp', 'Press'], exprs: ['3*x', '12+x'],
        condition: 'Imaginary shop · One design, one operator, constant speeds. Less time wins.',
      },
      explain: 'The press starts 12 seconds behind. It gains 2 seconds per card, so the gap closes after six cards.',
      decision: {
        problem: 'A rush order needs the shortest time from a cold start to the last card.',
        alternative: 'Set up the press once and each new card takes just one second.',
        tradeoff: 'The stamp can start immediately, but every extra card costs two more seconds than on the press.',
        use: 'When a customer orders another copy, check whether the press is still set up.',
      },
      apply: choice(
        'One operator prints 3 blue and 9 red cards. Each color needs its own 12 s press setup, then 1 s per card. Stamping takes 3 s per card. Switching tools is instant. Which plan is fastest?',
        ['Stamp blue, press red', 'Stamp both colors', 'Press both colors'],
        'Stamp blue in 9 s and press red in 21 s for a total of 30 s. Either tool alone takes 36 s.',
        'Split the job by color. Compare the two tools once for three cards and again for nine.',
      ),
      teach: 'A stamp takes 3 s per card. A press takes 12 s to set up, then 1 s per card, and each color needs its own setup. Why choose a different tool for 3 blue and 9 red cards? What would you do if the press were already set up for blue?',
      criteria: [
        'Count each setup separately and compare the two runs with the six-card tipping point.',
        'With blue ready, press blue in 3 s, then set up and press red in 21 s.',
      ],
    }
  }

  // These are worked examples, never measurements extracted from the PDF.
  // Require the topic and its physical context together in one source sentence.
  const models = [
    {
      topic: /\b(?:weights?|parameters?|precision|quantization|footprint)\b/i,
      matches: text => /\b(?:weights?|parameters?)\b/i.test(text)
        && /\b(?:memory|VRAM|FP16|BF16|bytes?|precision|quantiz\w+|[0-9]+-bit|GB)\b/i.test(text)
        && /\b(?:GPU|model|LLM|weights?|neural|inference|FP16|BF16|billion)\b/i.test(text),
      lesson: {
        goal: 'Will the weights fit on one GPU?',
        prerequisite: '8 bits make a byte. Here 1 GB is a billion bytes.',
        predict: choice(
          'Imagine 3 billion model weights stored at 16 bits each. How much space do the weights alone need?',
          ['6 GB', '3 GB', '48 GB'], '16 bits is 2 bytes. Three billion pairs of bytes take 6 GB.',
          'Pack each weight into two 8-bit boxes. Each billion weights fills two billion boxes.',
        ),
        visual: {
          kind: 'lab', variable: 'Billion weights', min: 1, max: 16, value: 3, step: 1, expr: '2*x', unit: 'GB',
          condition: 'Example with 2 bytes per weight. Excludes cache, activations and other allocations.',
        },
        apply: choice(
          'You have 12 GB and reserve 2 GB for everything else. How many 16-bit weights fit at most?',
          ['5 billion weights', '6 billion weights', '10 billion weights'],
          '10 GB remains. Two bytes per weight leaves room for five billion weights.',
          'Move the slider to six. The weights alone would consume the entire 12 GB.',
        ),
        teach: 'Why might a model still run out of memory after all its weights fit?',
        criteria: ['Show how the storage precision sets the byte count.', 'Name a second allocation that grows during use.'],
      },
    },
    {
      topic: /\b(?:bandwidth|movement|bottlenecks?)\b/i,
      matches: text => /\b(?:memory bandwidth|bandwidth[- ]bound|bandwidth bottleneck|HBM bandwidth)\b/i.test(text)
        && /\b(?:GPU|tokens?|weights?|data|compute|read|writes?|GB|memory[- ]bound|inference|transfer|access|model|loads?)\b/i.test(text),
      lesson: {
        goal: 'Find the fastest possible memory transfer.',
        prerequisite: 'A second holds 1,000 milliseconds.',
        predict: choice(
          'Imagine memory that moves at most 200 GB each second. How fast could it read 4 GB at full speed?',
          ['20 ms', '50 ms', '200 ms'], '4 ÷ 200 seconds gives 0.02 seconds, or 20 milliseconds.',
          'Think in smaller chunks. Moving 1 GB takes 5 ms. Four such chunks take four times as long.',
        ),
        visual: {
          kind: 'lab', variable: 'GB to read', min: 1, max: 20, value: 4, step: 1, expr: '1000*x/200', unit: 'ms',
          condition: 'Example at a sustained 200 GB/s. This times the transfer alone.',
        },
        apply: choice(
          'A new device doubles the bandwidth to 400 GB/s. How long does a 12 GB transfer take at full speed?',
          ['30 ms', '10 ms', '60 ms'], 'The data triples but the rate only doubles. Take 20 ms × 3 ÷ 2.',
          'At 400 GB/s, each 4 GB takes 10 ms. Count three blocks.',
        ),
        teach: 'When would doubling memory bandwidth barely improve response time?',
        criteria: ['Compare time spent moving data and computing.', 'Give a case where something else limits the response.'],
      },
    },
    {
      topic: /\b(?:batch\w*|throughput|scheduling)\b/i,
      matches: text => /\b(?:batch(?:es|ing|ed)?|mini[- ]?batch)\b/i.test(text)
        && /\b(?:throughput|latency|GPU|overhead|utilization)\b/i.test(text)
        && !/\bbatch(?:es)? (?:size )?of (?:one|1)\b/i.test(text),
      compare: /\b(?:setup|overhead)\b/i,
      duel: {
        kind: 'duel', variable: 'Requests', min: 1, max: 16, value: 4, step: 1, unit: 'ms per request',
        labels: ['Batch', 'One at a time'], exprs: ['(8+2*x)/x', '6'],
        condition: 'Example · Compare average work. A batch takes 8 ms plus 2 ms per request. A separate worker handles one request at a time in 6 ms each.',
      },
      lesson: {
        goal: 'Share one setup cost across a batch.',
        prerequisite: 'Work per request and waiting time are different quantities.',
        predict: choice(
          'Imagine 8 ms of setup per batch plus 2 ms of work per request. Four requests run together. What is the average work per request?',
          ['4 ms', '10 ms', '16 ms'], 'The batch takes 8 + 4 × 2 = 16 ms. Dividing by four gives 4 ms per request.',
          'Split the setup bill four ways. Each request pays 2 ms for setup and 2 ms for its own work.',
          ['Double the batch size and watch which part of the cost shrinks.',
            'The setup takes 8 ms only once. Share it across all four requests.',
            'That is the total time. Divide it among the four requests.'],
        ),
        decision: {
          problem: 'Repeating the same setup for every request takes time away from processing.',
          alternative: 'Start each request as it arrives to avoid waiting for a group to form.',
          tradeoff: 'A larger batch spreads setup across more requests but can keep the first one waiting.',
          use: 'Check the oldest request’s deadline before waiting for one more arrival.',
        },
        visual: {
          kind: 'lab', variable: 'Requests', min: 1, max: 16, value: 4, step: 1, expr: '(8+2*x)/x', unit: 'ms',
          condition: 'Example showing average work per request. One 8 ms setup plus 2 ms for each request.',
        },
        apply: choice(
          'The whole batch must finish within 20 ms. How many requests fit at most with the same costs?',
          ['6 requests', '10 requests', '4 requests'], 'Setup leaves 12 ms for requests. Six fit at 2 ms each.',
          'A seventh request raises the total time to 8 + 14 = 22 ms.',
        ),
        teach: 'How could batching cut average work yet make the first customer wait longer?',
        criteria: ['Separate the shared setup cost from total batch time.', 'Consider the delay while a batch fills.'],
      },
    },
  ]

  // A quoted unit price is enough for a *hypothetical* budget. Do not fit a
  // model to two measurements, or silently drop another divisor such as /layer.
  const qualified = /\b(?:not|never|if|would|suppos\w*|assum\w*|may|might|could|should|expect\w*|predict\w*|project\w*|estimat\w*|hypothesi\w*|forecast\w*|theoretic\w*|possibly|likely|about|approximately|roughly)\b/i
  // Accept a whole statement, never a trailing number from a range, error
  // bar or product. A missing terminator could conceal another denominator.
  const cost = /^([A-Za-z]+(?: [A-Za-z]+){0,4}) (?:takes|costs|requires|needs|uses|occupies) ([1-9]\d{0,4}) (bytes|[KkMGT]i?B|ms|µs|ns) per (token|request|item|sample|entry|page|block|record|image|frame|word|packet)(?: in this example)?[.!]$/
  const scoped = /\b(?:per|each|every|maximum|minimum|average|mean|median|peak|typical|rough|upper|lower)\b/i
  function budget(text, match) {
    const [, subject, amount, unit, item] = match
    const count = item === 'entry' ? 'entries' : item + 's'
    const total = n => amount * n + ' ' + unit
    const rate = amount + ' ' + unit + ' per ' + item
    const condition = subject + ' · Assume a constant ' + rate + ' and no overhead.'
    return {
      goal: 'Size a budget for ' + count + ', then work backwards from a limit.',
      prerequisite: 'Multiplication and division',
      predict: choice(
        'Try a made-up batch. ' + condition + ' How much for 4 ' + count + '?',
        [total(4), total(3), total(5)],
        'Four equal shares give 4 × ' + amount + ' = ' + total(4) + '.',
        'Pair two ' + count + ' to get ' + total(2) + '. Now put two pairs together.',
      ),
      visual: { kind: 'lab', variable: count, min: 1, max: 12, step: 1, value: 1, expr: amount + '*x', unit, condition },
      explain: 'This example borrows a number from the passage and assumes each extra ' + item + ' costs the same. “' + text + '”',
      apply: choice(
        'New budget, same assumption. How many whole ' + count + ' fit at most in ' + total(5) + '?',
        ['5 ' + count, '4 ' + count, '6 ' + count],
        total(5) + ' ÷ ' + rate + ' gives 5 ' + count + '.',
        'Five fit exactly. Six would need ' + total(6) + '.',
      ),
      teach: condition + ' What changes if each batch also needs a fixed setup cost?',
      criteria: ['Separate the one-time cost from the cost per ' + item + '.', 'Subtract setup from the budget before dividing.'],
    }
  }

  // Match only an explicit change in one named quantity with identical units.
  // The sentence stays visible so the reported conditions travel with the chart.
  const change = /^(.{2,65}?) (rose|fell|increased|decreased|grew|dropped|went|changed|improved|declined|jumped) from (\d{1,8}(?:\.\d{1,4})?) ?(ms|s|µs|ns|seconds|minutes|hours|%|[KkMGT]i?B|bytes|tokens\/s|requests\/s|tokens) to (\d{1,8}(?:\.\d{1,4})?) ?\4(?=$|[.,;)]| (?:under|in|for|after|with|when|at|on) )/
  function comparison(text, match) {
    const [, metric, , before, unit, after] = match
    const a = Number(before), b = Number(after)
    const direction = b > a ? 'Higher' : b < a ? 'Lower' : 'Unchanged'
    const alternatives = ['Higher', 'Lower', 'Unchanged'].filter(d => d !== direction)
    const start = before + (unit === '%' ? '' : ' ') + unit
    const end = after + (unit === '%' ? '' : ' ') + unit
    return {
      goal: 'Compare two values and test what they establish.',
      prerequisite: 'Compare two numbers in the same unit',
      predict: choice(
        '“' + metric + '” starts at ' + start + '. Where does the passage put the second value?',
        [direction, ...alternatives], text,
        'Locate ' + start + ' on the scale first. Compare ' + end + ' to that starting point.',
      ),
      visual: { kind: 'compare', labels: ['First value', 'Second value'], values: [a, b], unit, condition: text },
      explain: 'These are the two endpoints for “' + metric + '”. The numbers alone cannot tell us why.',
      apply: choice(
        'A colleague sees only the two values in the passage. Which claim can they defend?',
        ['The passage gives a second value of ' + end + '.', 'The next reading will be ' + end + '.', 'The result holds under every load.'],
        'The figures alone do not establish a cause or guarantee a future result.',
        'Cover the labels and imagine a third dot. Several positions would fit the first two readings.',
      ),
      teach: '“' + text + '” Propose a reason for the difference. What comparison would rule it out?',
      criteria: ['Give both values with their unit.', 'Name one rival explanation and a control for it.'],
    }
  }

  function tiles(text) {
    return {
      goal: 'Reconstruct the area proof by moving four identical triangles.',
      prerequisite: 'Area of a square',
      predict: choice(
        'Four 3-by-4 right triangles fit inside a square of side 7. Slide them to join the gaps. How much area stays uncovered?',
        ['25 square units', '12 square units', '49 square units'],
        'The floor has area 49. Four tiles cover 4 × 6 = 24. The gap has area 25.',
        'Two triangles form a 3 × 4 rectangle. Subtract two such rectangles from the floor.',
      ),
      visual: { kind: 'tiles' },
      explain: 'Same floor, same four tiles. Two gaps of areas a² and b² become one of area c². “' + text + '”',
      apply: choice(
        'New right triangle. The short sides measure 5 and 12. What is the longest side?',
        ['13', '17', '169'], '5² + 12² = 169, the area of a square of side 13.',
        'The sum gives an area. Take its square root to get a length.',
      ),
      teach: 'Four right triangles in a square show that a² + b² = c². Why does the argument need a right angle?',
      criteria: ['Show how the four tiles leave a square.', 'Explain why the two arrangements cover the same area.'],
    }
  }

  // A cue and its missing consequence, reason or counterpoint. Keep hedges in
  // the original wording. A contrast is not necessarily a causal relationship.
  // Splitting only works when both halves stand by themselves. A condition needs
  // its own subject (not "when arriving" or "if needed"), and a claim cannot stop
  // on a word that expects more. Passing a sentence over beats asking nonsense.
  const noClause = /^(?:one (?:is|was)|to|not|\w+(?:ing|ed)|it|they|this|that|these|those|there|he|she|desired|left|done|possible|necessary|so|any)\b/i
  const dangling = /[:;]$|\b(?:of|to|in|on|at|by|for|with|and|or|but|as|than|from|the|a|an|even|just|not|only|know|knowing)$/i
  const leaning = /^(?:(?:but|however|and|so|also|otherwise|then|this|that['’]?s?|these|those|they|he|she|for (?:example|instance)|check|see)\b|(?:Figure|Table|Listing|Chapter)\b)/i
  function relation(text) {
    text = text.replace(/\s*\[\d+\]/g, '')
    const result = text.match(/^(?:We|The authors) (?:observed|found|measured|reported|achieved) (.{5,105}?) ((?:in the (?:presence|absence) of|with|under|at|after|on) .{2,105})[.!]$/)
    if (result) return { type: 'finding', cue: result[2], target: result[1] }
    const lead = text.match(/^(When|If|Because) (.{6,105}?), (?:then )?(.{6,125})[.!]$/)
    if (lead) return lead[1] !== 'Because' && noClause.test(lead[2]) && !/^(?:there|it|they|this|these)\b/i.test(lead[2])
      ? null : { type: 'outcome', cue: lead[1] + ' ' + lead[2], target: lead[3] }
    const mid = text.match(/^(.{6,125}?) (because|when|if|but|so) (.{6,105})[.!]$/)
    if (mid) {
      const [, first, word, last] = mid
      const claim = first.replace(/,$/, '')
      if (word === 'when' || word === 'if') {
        if (noClause.test(last) || last.split(' ').length < 3 || dangling.test(claim)) return null
        return { type: 'outcome', cue: word + ' ' + last, target: claim }
      }
      if ((word === 'because' || word === 'but') && dangling.test(claim)) return null
      if (word === 'because') return { type: 'reason', cue: claim, target: last }
      if (word === 'but') return { type: 'contrast', cue: claim, target: last }
      if (first.endsWith(',')) return { type: 'outcome', cue: claim, target: last }
    }
    const action = text.match(/^([^,;]{4,80}?) ((?:(?:can|may|will|could) )?(?:reduces?|increases?|lowers?|raises?|improves?|decreases?|limits?|prevents?|avoids?|adds?|enables?|requires?|allows?|eliminates?|results? in|leads? to|causes?) .{5,115})[.!]$/)
    // "One of the causes is" and "The second requires" name no subject to ask about.
    if (action && !/\bwhose\b|\b(?:not|never|does|cannot|to|and|or|also|of|the|a|an|that|which|first|second|third|other)$/i.test(action[1]) &&
        !/^\S+ (?:is|are|was|were)\b/.test(action[2]))
      return { type: 'action', cue: action[1], target: action[2] }
    return null
  }

  const roles = {
    finding: ['Test setting', 'Observation', 'Which result did the authors report?'],
    reason: ['Claim', 'Reason given', 'Why does the author say this?'],
    outcome: ['Starting point', 'What follows', 'What follows in this passage?'],
    contrast: ['Opening claim', 'Counterpoint', 'What qualification comes next?'],
    action: ['Subject', 'What it does', 'How does the author finish this claim?'],
  }

  // When the author specifies a direction, vary just that one prediction.
  // A phrase that includes its own explanation would give the answer away.
  function directions(target) {
    const verb = target.match(/^((?:(?:can|may|will|could) )?)(increases?|decreases?|reduces?|raises?|lowers?) ([^,;]{4,85})$/)
    if (verb && !/\b(?:from|by|to|and|but|with)\b|\d/.test(verb[3])) {
      const [, modal, action, object] = verb
      const ending = action.endsWith('s') ? 's' : ''
      const reverse = /^(increase|raise)/.test(action) ? 'decrease' : 'increase'
      return [modal + reverse + ending + ' ' + object, modal + 'leave' + ending + ' ' + object + ' unchanged']
    }
    const effect = target.match(/^(.{4,70}) (rises?|falls?|increases?|decreases?|grows?|shrinks?)$/)
    if (!effect) return []
    const [, what, action] = effect
    const ending = action.endsWith('s') ? 's' : ''
    const reverse = /^(rise|increase|grow)/.test(action) ? 'decrease' : 'increase'
    return [what + ' ' + reverse + ending, what + ' stay' + ending + ' constant']
  }

  // `used` are the choices of the first question. Offering them again would let
  // the learner rule out the answer just revealed.
  function connection(source, candidates, used = []) {
    const { text, type, cue } = source
    const [target, reason] = source.target.split(/ because (.+)/)
    const [from, to, ask] = roles[type]
    const options = new Set([target, ...directions(target)])
    // Other contexts supply alternatives when the text gives no direction.
    const alternatives = candidates.filter(c => c !== source && c.cue !== cue && c.target !== target)
    alternatives.sort((a, b) => Number(b.type === type) - Number(a.type === type))
    for (const c of alternatives) {
      if (options.size === 3) break
      if (!used.includes(c.target) && !cue.includes(c.target) && !c.target.includes(target)) options.add(c.target)
    }
    const steps = [step(from, cue), step(to, target)]
    if (reason) steps.push(step('Why', reason))
    const repair = reason ? 'Follow the reason first. “' + reason + '” Which way does that push the result?'
      : type === 'reason' ? 'Start with “' + target + '”. Which claim does this help explain?'
      : 'Start at “' + target + '” and trace back to “' + cue + '”.'
    // In a tiny source there may be no alternatives. Ask which relationship
    // is stated rather than inventing extra findings.
    const predict = options.size === 3
      ? choice('“' + cue + (type === 'action' ? ' …' : '') + '” ' + ask, [...options], text, repair)
      : choice('How does “' + target + '” relate to “' + cue + '” here?',
          [to, ...['Reason given', 'Counterpoint', 'What follows'].filter(s => s !== to).slice(0, 2)], text, repair)
    return {
      goal: options.size === 3 ? from + ' → ' + to.toLowerCase() : 'Reconstruct a claim from two fragments.',
      prerequisite: 'Use the situation in the passage.',
      predict,
      visual: { kind: 'sequence', steps },
      explain: text,
      teach: predict.question + offered(predict) +
        ' Why does yours fit? Then change one detail: would the statement still hold?',
      criteria: ['In this passage “' + cue + '” goes with “' + target + '”' + (reason ? ' because ' + reason : '') + '.',
        'Names a changed detail and says whether the statement would still hold.'],
    }
  }

  function fromTest([page, prompt, why, ...options], text) {
    // Without a passage that visibly bears on the question, name only the page.
    const cue = text ? 'On page ' + page + ', look for the clue in “' + short(text) + '”'
      : 'Reread page ' + page + ' with this question in mind.'
    const predict = choice(prompt, options, why, cue)
    return {
      goal: 'Test a decision against the passage.',
      prerequisite: 'Start with the evidence on page ' + page + '.',
      predict,
      visual: { kind: 'sequence', steps: [step('On page ' + page, text ? short(text) : 'Check this page in the original.'), step('Reasoning', why)] },
      explain: why,
      teach: prompt + offered(predict) + ' Which detail rules out the closest alternative to your choice?',
      criteria: ['The answer is “' + options[0] + '”. ' + why, 'Says why “' + options[1] + '” does not fit.'],
    }
  }

  // Short sources may have neither a test nor a clear argument. Keep this
  // exercise explicitly about recall, with the actual passage as the key.
  function recall(text, page, bank, vocabulary) {
    let prompt = bank?.[1], options = bank?.slice(3)
    if (!bank) {
      const token = /[\p{L}\p{N}][\p{L}\p{N}-]*/gu
      const words = text.toLowerCase()
      const terms = [...new Set(words.match(token))].filter(t => t.length >= 3)
      if (!terms.length) return null
      const longest = terms.slice().sort((a, b) => b.length - a.length)
      const other = [...vocabulary].filter(t => !words.includes(t))
        .sort((a, b) => Math.abs(a.length - longest[0].length) - Math.abs(b.length - longest[0].length))
      // If there's only one sentence, hide all three choices and ask about
      // the first gap. Leaving the other two visible gives away the answer.
      options = other.length >= 2 ? [longest[0], ...other.slice(0, 2)] : terms.filter(t => longest.slice(0, 3).includes(t))
      if (options.length < 3) return null
      const hidden = text.replace(token, word => options.includes(word.toLowerCase()) ? '____' : word)
      prompt = 'Fill the first gap. “' + hidden + '”'
    }
    const answer = options[0]
    const predict = choice(prompt, options, text,
      'Read around the gap. Try the passage aloud with “' + answer + '” in place.')
    return {
      goal: 'Recall the wording on page ' + page + '.',
      prerequisite: 'No prior reading required.',
      predict,
      visual: { kind: 'sequence', steps: [step('Missing word', answer), step('In context', text)] },
      explain: 'This checks recognition. Can you reconstruct the idea without copying the sentence?',
      teach: prompt + offered(predict) + ' Say what the sentence means in your own words and give an example.',
      criteria: ['The missing word is “' + answer + '”: ' + text,
        'Gives a concrete example or a restatement in the learner’s own words.'],
    }
  }

  function repository({ book, files }, start, end) {
    const stops = []
    for (let i = start; i < end; i++) {
      const item = book.items[i]
      if (!item.focus || !Array.isArray(item.options) || item.options.length !== 3) continue
      // Older editions may have a prompt without the paired code and narration.
      // Never borrow a quiz or the next chapter's text as an explanation.
      const ref = book.refs?.[item.p]
      const file = files?.[ref?.file]?.path
      const explanation = book.items[i + 1]
      if (!file || !Array.isArray(ref?.excerpt) || !Number.isInteger(ref.line) || !Number.isInteger(ref.start)) continue
      if (i + 1 >= end || !explanation?.t || explanation.quiz || explanation.focus || explanation.p !== item.p) continue
      const offset = ref.line - ref.start
      if (!ref.excerpt[offset]?.trim() || (item.branch && !ref.excerpt[offset + 1]?.trim())) continue
      const location = file + ' · L' + ref.line
      const why = explanation.t
      const repair = item.branch
        ? 'Find the colon at ' + location + '. Read the very next indented line.'
        : 'Use the surrounding names at ' + location + ' to check the answer.'
      const prompt = item.focus.includes('____') ? 'Which name fills this gap? ' + item.focus.split('\n').at(-1) : item.focus
      const test = choice(prompt, item.options, why, repair)
      // A branch only tells us the first statement. Never present later lines
      // (possibly unreachable after a return) as having actually run.
      const steps = []
      const last = item.branch ? offset + 1 : offset
      for (let n = Math.max(0, offset - 2); n <= last; n++) {
        const code = ref.excerpt[n]
        if (code?.trim()) steps.push(step('L' + (ref.start + n), short(code, 220)))
      }
      if (steps.length < 2) steps.unshift(step('File', file))
      const readmeGap = /\.(md|mdx|rst|txt)$/i.test(file) && item.focus.includes('____')
      stops.push({ item, file, test, steps, readmeGap, ref: { p: item.p, i } })
    }
    if (!stops.length) return null
    // A gap in a readme shows no code around it. Use one only when there is nothing else.
    const code = stops.filter(s => !s.readmeGap)
    const pool = code.length ? code : stops
    const chosen = pool.find(s => s.item.branch) || pool[0]
    const { item, file, test, steps, ref } = chosen
    const other = pool.find(s => s.file === file && s.test.question !== test.question &&
      !steps.some(line => line.detail.includes(s.item.solution)))
    const graded = other || chosen
    const line = graded.item.focus.split('\n').at(-1)
    const where = graded.file + ' · L' + book.refs[graded.item.p].line
    const visual = { kind: 'trace', steps }
    if (item.branch) {
      const alternate = steps.map(s => s.detail)
      alternate[alternate.length - 1] = 'Skip ' + steps.at(-1).label + ' because the condition is false.'
      visual.fork = { change: 'Suppose the condition at ' + steps.at(-2).label + ' is false.', steps: alternate }
    }
    return {
      ref,
      goal: item.branch ? 'Find the first action when the test succeeds.' : 'Follow a source stop in ' + short(file, 72) + '.',
      prerequisite: 'Read line numbers in source order.',
      predict: test,
      visual,
      explain: short(file, 72) + ' · ' + test.why,
      apply: other?.test || null,
      teach: where + ' · “' + short(line, 220) + '”. ' + (graded.item.branch
        ? 'Give one input that enters this branch and one that skips it.'
        : 'Describe what this line does here.'),
      criteria: ['The answer is “' + graded.test.options[graded.test.answer] + '”. ' + graded.test.why,
        graded.item.branch
          ? 'Gives an input for each side of the condition and says which line is skipped.'
          : 'Separates what the source says from any guess about what happens when it runs.'],
    }
  }

  // Narration can split a sentence across adjacent items. Keep its first
  // reference and never join across a section boundary or visual stop.
  function* sentences(book, start, end) {
    for (let i = start; i < end; i++) {
      const item = book.items[i]
      if (item.focus || item.quiz || item.t.endsWith('Listen for the main idea and how you could use it.')) continue
      let ref = { p: item.p, i }
      let words = item.t.trim()
      let boundary = Infinity
      const next = book.items[i + 1]
      if (i + 1 < end && next.sec === item.sec && !next.focus && !next.quiz &&
          !/[.!?]$/.test(words) && /^[a-z]/.test(next.t) && words.length >= 24) {
        boundary = words.length
        words = words.replace(/-$/, '') + (words.endsWith('-') ? '' : ' ') + next.t
        i++
      }
      for (const match of words.matchAll(/.+?(?:[.!?](?=\s)|$)/gs)) {
        const text = match[0].trim().replace(/\s+/g, ' ')
        if (match.index >= boundary) ref = { p: next.p, i }
        if (text.length >= 8) yield { text, ref }
      }
    }
  }

  // Between two sentences that fit a lab, prefer the one with more of its vocabulary.
  const technical = /\b(?:GPU|memory|VRAM|HBM|bytes?|weights?|parameters?|precision|quantiz\w+|bandwidth|batch\w*|throughput|latency|tokens?|inference|overhead|utilization|compute)\b/gi
  const termsOf = value => new Set(value.toLowerCase().match(/[\p{L}\d-]{4,}/gu) || [])
  function overlap(tags, sentence) {
    let score = 0
    for (const term of tags) if (sentence.has(term)) score++
    return score
  }

  // Words that tie two sentences to no particular subject.
  const common = new Set(('about after also another because been before being between both could does down each even ' +
    'every first from have here however into just like made make many might more most much must only other over ' +
    'same should some such than that their them then there these they this those through under used uses using ' +
    'very well were what when where which while will with without would your').split(' '))

  const noise = /[|�]|https?:|\S@\S+\.\w|\bthis book\b|\b(?:chapter|section|copyright|ISBN|preface|permissions?|my|I|mine|acknowledgments|dedication)\b/i
  const caption = /^(?:Figure|Table|Listing)\b/
  // A sentence cut at "e.g." or inside brackets is only part of one.
  const whole = text => !/\b(?:e\.g|i\.e|vs|etc)\.$/.test(text) &&
    text.split('(').length === text.split(')').length && text.split('“').length === text.split('”').length

  // An imported edition never changes in place. Rank examples once, independent
  // of opening order, so an introduction cannot steal a later chapter's lab.
  const assignments = new WeakMap()
  function examplesFor(book) {
    if (assignments.has(book)) return assignments.get(book)
    const eligible = []
    book.chapters.forEach(({ name, at }, chapter) => {
      const end = book.chapters[chapter + 1]?.at ?? book.items.length
      const topic = termsOf(name)
      const best = new Map()
      for (const { text, ref } of sentences(book, at, end)) {
        if (text.length > 260 || !/^[A-Z0-9].{22,}[.!]$/.test(text) || noise.test(text)) continue
        for (const example of models) {
          if (!example.matches(text)) continue
          const score = Number(example.topic.test(name)) * 10 + overlap(topic, termsOf(text)) +
            new Set(text.toLowerCase().match(technical)).size
          if (!best.has(example) || score > best.get(example).score) {
            const visual = example.compare?.test(text) ? example.duel : example.lesson.visual
            best.set(example, { score, chapter, ref, text, lesson: example.lesson, visual })
          }
        }
      }
      eligible.push(...best.values())
    })
    const chosen = new Map()
    const used = new Set()
    for (const candidate of eligible.sort((a, b) => b.score - a.score)) {
      if (chosen.has(candidate.chapter) || used.has(candidate.lesson)) continue
      chosen.set(candidate.chapter, candidate)
      used.add(candidate.lesson)
    }
    assignments.set(book, chosen)
    return chosen
  }

  function pdf({ book, tests }, chapter, start, end, useBank) {
    const topic = termsOf(book.chapters[chapter].name)
    // A test row that answers itself, or asks about the front matter, tests nothing.
    const ideasOf = value => [...termsOf(value)].filter(word => !common.has(word))
    const numbered = /\b(?:listing|figure|table) \d/i
    const circular = row => {
      const asked = termsOf(row[1]), answer = ideasOf(row[3])
      return answer.length > 0 && answer.every(word => asked.has(word))
    }
    const bank = (useBank && tests?.[chapter] || []).filter(row =>
      row.length === 6 && new Set(row.slice(3)).size === 3 && row[1].length <= 300 && row[2].length <= 320 &&
      (row[1].includes('____') || !noise.test(row[1]) && !numbered.test(row[1]) && !circular(row))
    ).map(row => ({ row, tags: termsOf(row.slice(1, 4).join(' ')), score: -1 }))
    const links = []
    const plain = []
    let heading
    // How many sentences use each word. A word found all over a chapter links nothing.
    const uses = new Map()
    let read = 0
    const vocabulary = new Set()
    let measurement, rate
    for (const source of sentences(book, start, end)) {
      const { ref, text } = source
      if (text.length > 260 || text.endsWith('?')) continue
      const words = termsOf(text)
      read++
      for (const word of words) uses.set(word, (uses.get(word) || 0) + 1)
      // Several unrelated topics may share a page. Match the question to its
      // closest passage instead of attaching it to the first sentence there.
      for (const test of bank) {
        if (test.row[0] !== ref.p) continue
        const score = overlap(test.tags, words)
        if (score > test.score) Object.assign(test, { source, score })
      }
      if (noise.test(text)) continue
      if (vocabulary.size < 100) for (const word of words) vocabulary.add(word)
      if (/\bright[- ](?:angled )?triangle\b/i.test(text) && /Pythagor|a²\s*\+\s*b²\s*=\s*c²/i.test(text))
        return { ...tiles(text), ref }
      const price = text.match(cost)
      if (price && !qualified.test(text) && !scoped.test(price[1])) rate ??= { ...budget(text, price), ref }
      const pair = text.match(change)
      if (pair && !qualified.test(text))
        measurement ??= { ...comparison(text, pair), ref }
      if (text.length < 24 || caption.test(text) || !whole(text)) continue
      // A gap is only a fair question in a sentence: not a heading, a bullet or a lead-in.
      // A line with no full stop is kept in reserve, for a page with nothing else.
      if (/^[A-Z0-9“"].*[^:;,]$/.test(text) && !/^\d+\.\d/.test(text) && text.split(/\s+/).length >= 5) {
        if (!/[.!]["”]?$/.test(text)) heading ??= source
        else if (plain.length < 4) plain.push(source)
      }
      const parts = relation(text)
      if (!parts || !/^[A-Z0-9]/.test(text) || /\b(?:this|these|it|they|that|he|she)\b/i.test(parts.cue.split(' ')[0])) continue
      if (!whole(parts.cue) || !whole(parts.target) || leaning.test(parts.target) || parts.target.split(' ').length < 2 ||
          (parts.type !== 'action' && parts.cue.split(' ').length < 3)) continue
      // Prefer a self-contained mechanism tied to the chapter, especially a
      // change that can be predicted, over an isolated anecdote or heading.
      const score = overlap(topic, words) * 3 + (parts.type === 'contrast' ? 0 : 2)
        + Number(/\b(?:increases?|reduces?|decreases?|doubles?|requires?|causes?|instead|higher|lower|faster|slower|rise[sd]?|falls?)\b/i.test(text)) * 3
        + Number(/\b(?:because|when|if)\b/i.test(text)) + Number(/\d|[A-Z]{2}/.test(text))
      if (links.length === 12 && score <= links.at(-1).score) continue
      if (links.some(s => s.text === text)) continue
      links.push({ ...source, ...parts, score })
      links.sort((a, b) => b.score - a.score)
      if (links.length > 12) links.pop()
    }
    if (rate || measurement) return rate || measurement
    const model = examplesFor(book).get(chapter)
    if (model) {
      const { lesson, visual, ref, text } = model
      return { ...lesson, visual, ref, explain: 'The example illustrates this passage. “' + text + '”' }
    }

    const candidates = []
    const blanks = []
    // A passage that shares a word or less with the question is no clue to it.
    const supported = bank.some(test => test.score >= 2)
    for (const { row, source, score } of bank) {
      if (!source || supported && score < 2 && !row[1].includes('____')) continue
      if (row[1].includes('____')) blanks.push({ ...source, passage: source.text, text: row[2], make: () => recall(row[2], row[0], row) })
      else candidates.push({ ...source, passage: source.text, text: row[1], make: () => fromTest(row, score < 2 ? '' : source.text) })
    }
    for (const link of links) candidates.push({ ...link, link: true, make: used => connection(link, links, used) })
    candidates.push(...blanks)
    if (!plain.length && !candidates.length && heading) plain.push(heading)
    for (const s of plain) candidates.push({ ...s, make: () => recall(s.text, s.ref.p, null, vocabulary) })
    let first, opening
    for (const candidate of candidates) {
      const activity = candidate.make()
      if (!activity) continue
      first = { ...activity, ref: candidate.ref, apply: null }
      opening = candidate
      break
    }
    if (!first) return null
    // The second case has to come from what was just explored, or recalling it
    // tomorrow recalls nothing. The same page or two shared ideas is best, one
    // shared idea will do, and otherwise there is no second case.
    const ideas = candidate => [...termsOf(candidate.passage || candidate.text)]
      .filter(word => !common.has(word) && uses.get(word) <= Math.max(3, read / 10))
    const studied = new Set(ideas(opening))
    const shared = candidate => candidate.ref.p === opening.ref.p ? 2 : overlap(ideas(candidate), studied)
    const related = candidates.filter(c => c !== opening && c.text !== opening.text && shared(c))
      .sort((a, b) => Math.min(2, shared(b)) - Math.min(2, shared(a)))
    for (const candidate of related) {
      const activity = candidate.make(first.predict.options)
      // A sentence the first step has already shown is no test of anything.
      if (!activity || activity.predict.question === first.predict.question ||
          (opening.passage || opening.text).includes(activity.predict.why) ||
          candidate.link && activity.predict.options.includes(first.predict.options[first.predict.answer])) continue
      first.apply = { ...activity.predict, why: 'Page ' + candidate.ref.p + ' · ' + activity.predict.why }
      // The Explain step comes after the second question, so it is graded as that one.
      Object.assign(first, { teach: activity.teach, criteria: activity.criteria })
      break
    }
    return first
  }

  // The rows of `data.tests` are also the chapter test. A caller that has not seen
  // the test taken passes { bank: false } to leave its questions and answers unasked.
  function build(data, chapter, { bank = true } = {}) {
    const { chapters, items } = data.book
    if (!chapters[chapter]) return null
    const start = chapters[chapter].at
    const end = chapters[chapter + 1]?.at ?? items.length
    const activity = data.book.code ? repository(data, start, end) : pdf(data, chapter, start, end, bank)
    if (!activity) return null
    const name = short(chapters[chapter].name, 74)
    // The title stands above both cases, so a name that holds either answer gives way.
    const shown = [activity.predict, activity.apply].some(test =>
      test && name.toLowerCase().includes(test.options[test.answer].toLowerCase()))
    const title = shown ? 'Chapter ' + chapter : name
    return { title, practiceOnly: true, ...activity }
  }

  return { build, sample }
})()
if (typeof module === 'object') module.exports = DiscoverySource

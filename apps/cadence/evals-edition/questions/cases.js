// The offline alternative to a spoken answer. One block per chapter, starting at index 1.
// Lines: three follow-ups (repairs.js), three explanation skills and one application (rubrics.js).
// Chapter 4 has no application line because oral.js shows agreementCase there.
// Columns: right action | wrong action | sound reasoning | misconception.
const caseBank = [
  null,
  `Read a sample of actual billing exchanges.|Rewrite the instructions based on the ticket count.|Examples reveal which step first went wrong.|Complaint volume identifies the faulty instruction.
Ask for at most 59 words.|Ask for exactly 60 words.|An exclusive upper bound rules out 60 itself.|An upper bound always includes the stated number.
Compare forwarded messages across both versions.|Compare new forwarded messages with new direct mail.|Matching the slice isolates change across versions.|A gap between mail types proves a new regression.
Trace the date from user input through parsing to booking.|Inspect only the timestamp on the final confirmation.|The first divergence helps locate the faulty component.|The last visible error identifies its cause.
Divide wrong dates by all eligible bookings with verified dates.|Divide complaints by the number of corrected bookings.|A trusted reference catches quiet mistakes too.|A booking without a complaint is necessarily correct.
Repair the parser and replay held-out date cases.|Patch the example in the prompt and verify that one booking.|Unseen examples test whether the fix generalizes.|Reproducing one corrected example proves broad coverage.
Compare overseas date errors on matched cases across versions.|Compare all current bookings with last month’s global rate.|A large domestic improvement can hide an overseas decline.|A better overall rate implies every subgroup improved.`,
  `Include the prior plan and the follow-up.|Include only the latest date and the system prompt.|The earlier exchange identifies what should move.|A weekday uniquely identifies the event.
Score coverage of the required facts.|Count matching words after removing punctuation.|Different wording can carry the same facts.|Lexical overlap guarantees the same meaning.
Run both prompts on identical requests with one rubric.|Give the new prompt recent cases and the old one historical cases.|Matching the requests reduces case-mix effects.|Equal sample size guarantees equal difficulty.
Inspect the text actually delivered to the model.|Check only that the policy exists in storage.|An indexed document can be absent from the prompt.|A successful index update guarantees retrieval.
Replace the evidence with the verified current policy alone.|Replace the evidence and upgrade the model together.|A single change isolates evidence quality.|Two simultaneous improvements reveal which one mattered.
Investigate the retrieval and context pipeline first.|Conclude the generator can never be at fault.|Recovery with fixed evidence implicates the original context.|One successful replay rules out future generation errors.
Compare the reply with both dated policies.|Check only whether both documents were fetched.|A model can prefer stale evidence even when both are present.|Finding a current passage guarantees it was followed.`,
  `Record “Search dropped wheelchair access.”|Record “Poor search experience.”|A specific observation lets another person verify it.|A broad sentiment is enough to reproduce the failure.
Group by lost user constraints.|Group by which reviewer wrote the note.|Different filters can fail in the same way.|Different topics always need separate failure classes.
Audit tone on a representative set including earlier failures.|Audit tone only after every other check passes.|Stopping early censors later mistakes.|The first issue makes all later issues irrelevant.
Use a trace per row and a flag per failure type.|Give each trace one mutually exclusive failure code.|Separate flags preserve overlaps.|One category per trace preserves co-occurrence.
Mark both budget and tone in one row.|Duplicate the trace and count it as two sessions.|One interaction can contain two distinct failures.|Two mistakes double the number of users exposed.
Divide tone failures by all eligible assessed traces.|Divide tone failures by total error tags.|One trace can contribute several tags.|Tags and eligible conversations have the same denominator.
Relabel comparable traces for every applicable issue.|Keep the first-error rule and collect more of the same.|Earlier errors can prevent tone from being recorded.|More data removes a systematic labeling bias.`,
  `Give both reviewers fresh cases to label privately.|Let them compare answers before entering labels.|Seeing a peer’s decision can induce agreement.|Consensus after discussion measures independent reliability.
Compute (0.90 − 0.80) ÷ (1 − 0.80).|Compute 0.90 − 0.80 and report 0.10 as κ.|The excess is half of the available improvement.|The ten-point difference is already normalized.
Use Krippendorff’s alpha on overlapping ratings.|Treat absent labels as negative votes.|Missing entries need not erase usable reviewer pairs.|An absent rating is evidence of disagreement.
Collect private judgments and reasons first.|Have the lead reviewer announce a verdict first.|Private notes preserve independent interpretations.|Hearing the lead first reveals natural disagreement.
Define when an investor inquiry requires a reply and show edge cases.|Add “use good judgment” to every email rule.|A boundary example makes the rule repeatable.|Experienced reviewers always interpret vague labels alike.
Remeasure independent agreement on new emails.|Retest only the examples resolved together.|Fresh examples check whether the rule transfers.|Remembering prior decisions proves the rule is general.`,
  `Parse the schema and use calibrated judgment for tone.|Use a JSON parser to certify both properties.|Valid structure can still contain a rude reply.|A schema ensures the reader will find the answer polite.
Evaluate on untouched human-labeled cases.|Reuse the tuning examples with a new shuffle.|Repeated tuning can exploit quirks of the evaluation set.|Reordering samples restores their independence.
Look for genuine passes marked as failures.|Look for genuine failures marked as passes.|Perfect specificity rules out false passes here.|Lower sensitivity means more bad answers pass.
Compare against independent human labels on typical traffic.|Use the judge’s own ratings as the reference.|An external reference exposes systematic errors.|Repeated self-agreement establishes accuracy.
Check both rejected good answers and accepted bad ones.|Count only bad answers that slipped through.|The two errors push the observed rate in opposite directions.|One direction determines both sensitivity and specificity.
Hold if plausible corrected rates cross the release threshold.|Release whenever the raw point estimate clears the bar.|Calibration uncertainty can change the decision.|More unlabeled traffic eliminates judge bias.
Treat the corrected estimate as undefined.|Report half the raw pass rate as corrected.|0.5 + 0.5 − 1 leaves a zero denominator.|A million samples restore a missing signal.`,
  `Check whether the refund was issued.|Average the politeness scores of each turn.|Friendly replies can still leave the task unfinished.|A positive tone guarantees task success.
Include the preference stated earlier.|Score the last reply on fluency alone.|The earlier request defines what the reply must respect.|The last sentence always contains every constraint.
Keep a focused one-turn regression.|Require a complete simulated journey on every run.|A minimal replay can isolate a context-free bug cheaply.|Longer tests always locate the root cause more precisely.
Give the traveler a budget and a rule for revealing dates.|Ask the simulator to be realistic with no specific goal.|Concrete goals make behavior and outcomes checkable.|A fluent conversation guarantees a realistic task.
Check the confirmed itinerary and set a turn limit.|Count any conversation ending as a success.|A timeout can end the run without achieving the goal.|Stopping and succeeding are interchangeable.
Compare turn counts, corrections and failures with real trips.|Check only that generated conversations differ from one another.|A varied simulator can still misrepresent users.|Diversity alone establishes realism.
Replay the date revision through the final booking.|Send only the final booking request.|The earlier revision creates the memory obligation.|A correct guess on the last turn proves memory.`,
  `Precision is 3/6 and recall is 3/12.|Precision is 3/12 and recall is 3/6.|Precision concerns returned hits and recall concerns all relevant items.|Both scores use only documents returned by the system.
Give the query 1/2.|Give the query 2/3.|Only the rank of the first useful result enters reciprocal rank.|Reciprocal rank counts every useful result.
Use normalized discounted cumulative gain.|Use only whether any result is relevant.|Highly relevant results near the top earn more credit.|Swapping the best and worst results leaves ranking quality unchanged.
Hold query, prompt and model fixed.|Replace the evidence and switch models.|Changing one input makes recovery interpretable.|A new model is necessary to measure retrieval.
Insert an authoritative passage containing the answer.|Insert a popular passage on the same topic.|Topic similarity alone can omit the needed fact.|A close embedding guarantees answer coverage.
Inspect evidence supply after recovery and generation or labels after persistent failure.|Conclude retrieval failed in either outcome.|A controlled swap changes what evidence is available.|Every wrong response is a retrieval failure.
Move the same passages while fixing everything else.|Shuffle passages and rewrite the query.|Reordering preserves the set of retrieved facts.|Changing the question cannot affect how passages are used.`,
  `Fix the staff ID argument mapping.|Replace the calendar tool with a different service.|The right function can receive the wrong identifier.|Correct selection guarantees correct parameters.
Compare the returned error with the success claim.|Treat the success claim as proof of execution.|The final answer can contradict the tool result.|A confident confirmation overrides a failed call.
Compare failures per visit for each transition.|Rank transitions by total failures alone.|More traffic can produce more errors at lower risk.|The largest count always identifies the riskiest step.
Reconstruct selection, inputs, execution and the final response.|Evaluate only the customer-facing text.|The trace separates a bad request from a misread result.|The same final error always has the same cause.
Start with the incorrect tool choice.|Attribute every downstream error to a separate root cause.|One wrong selection can invalidate later steps.|Every visible symptom requires an independent fix.
Replay after fixing selection and inspect arguments and handling.|Stop as soon as the intended tool is selected.|Correcting an early error can expose a second bug.|Once selection works the remaining steps are guaranteed.
Inspect how the agent interpreted the result.|Change the tool to always return available.|The service correctly reported a refusal.|A confirmation in the reply proves the booking succeeded.`,
  `Run a reproducible recipient test in CI.|Wait for support to spot it again.|A failing check can block deployment.|A production dashboard prevents a bad build from shipping.
Check and block before display.|Scan the transcript after sending.|Once shown, information has already been disclosed.|A delayed alert prevents the original exposure.
Add a reproducible case with an expected outcome.|Archive only the complaint count.|A specific assertion detects recurrence.|The number of complaints defines correct behavior.
Inspect the incident and sample related traffic.|Assume one complaint represents every session.|A trace shows what happened and sampling estimates frequency.|A single example establishes prevalence.
Block releases that reproduce the verified mistake.|Block only if the overall average falls.|A rare critical case can regress unnoticed in aggregate.|An average gain rules out individual regressions.
Track recurrence and new failure rates on live traffic.|Track only how many tests ran before launch.|Production input can differ from test data.|Passing CI guarantees behavior on future inputs.
Gate the response before it reaches the screen.|Run the same check every night.|Detection after delivery cannot undo exposure.|Nightly review prevents the first disclosure.`,
  `Revisit decisions affected by the new rule.|Keep earlier labels under their original meaning.|Mixed definitions make scores hard to compare.|The date of labeling makes two meanings interchangeable.
Estimate frequency on representative traffic.|Divide each error count by the size of the error-only sample.|Selection excluded successful sessions.|A larger error-only sample removes selection bias.
Inspect both typical and unusual examples.|Apply one tag based on matching phrases.|Identical wording can hide different failures.|Text similarity guarantees a common cause.
Show the request, property facts and draft together.|Show only the generated draft and its score.|Source evidence makes claims verifiable.|A plausible draft establishes factual accuracy.
Keep the criterion and verdict controls beside the evidence.|Move the rubric to a separate workspace on each decision.|Less switching helps reviewers apply the same rule.|Fast clicks alone demonstrate consistent judgment.
Let reviewers filter and revise affected prior decisions.|Apply the revision only to future labels.|A changed rule can invalidate earlier classifications.|Earlier decisions remain comparable under every new definition.
Check boundary cases before tagging the cluster.|Trust the most central email as representative of all.|Outliers can require a different label.|One typical example guarantees a homogeneous group.`,
  `Verify the proposed rule on unseen examples.|Accept the most persuasive cluster name.|A useful category predicts what belongs in it.|A fluent title proves the grouping is correct.
Use 6 + 1.5 × (6 − 2) = 12.|Use 6 + 1.5 × 6 = 15.|The multiplier applies to the distance between quartiles.|The upper quartile itself measures the spread.
Find semantic neighbors and inspect them.|Search only for identical phrases.|Paraphrases can describe the same failure.|Different wording rules out a shared cause.
Recompute the chart from rows and inspect joins.|Accept the chart if its labels look reasonable.|A duplicate join can inflate a rate or count.|A polished chart validates the calculation.
Consider whether harder tasks take longer and fail more.|Assume every added turn causes errors.|Task difficulty can influence both variables.|Correlation establishes a single causal direction.
Compare similar tasks or randomize a length intervention.|Compare all long sessions against all short ones.|Comparable groups reduce differences in task mix.|Larger unmatched groups eliminate confounding.
Check whether mistakes precede extra clarifications.|Use total turns alone to infer what happened first.|Users may keep talking to repair a bad answer.|An event at the end must cause earlier mistakes.`,
  `Place stable instructions first and customer data later.|Start every request with a unique customer identifier.|Shared leading tokens can be reused.|Identical endings guarantee a shared prefix.
Measure quality and cost on held-out routed cases.|Select the cheapest threshold using training data only.|A routing proxy can fail on unseen inputs.|Lower spend automatically validates response quality.
Inspect time spent on both sequential calls.|Measure only the fallback model’s execution time.|An escalated user waits for both attempts.|Sequential calls take only the longer call’s duration.
Require and validate the field with a regression test.|Switch to a larger model and skip the field check.|An explicit contract can catch omissions cheaply.|A larger model guarantees every field is returned.
Reuse a stable prefix for repeated requests.|Rewrite the shared instructions uniquely per request.|Repeated computation can be avoided for matching prefixes.|More variation increases prefix reuse.
Roll back when a defined quality floor is breached.|Keep any change that lowers average spend.|Cost savings can coexist with unacceptable failures.|A cheaper response always improves user outcomes.
Inspect escalated latency and the 99th percentile.|Use only the mean duration of the cheap call.|Sequential fallback makes some users wait twice.|Lower average cost guarantees shorter waits for everyone.`,
  `Relabel a representative sample for every applicable failure.|Estimate later failures from first-error tags alone.|Early stopping hides subsequent mistakes.|Missing labels mean later stages succeeded.
Improve judge calibration against trusted labels.|Collect more unlabeled outputs from the same judge.|A zero correction denominator signals no discriminating power.|More observations remove a systematic absence of signal.
Inspect freshness, indexing and ranking of the fee source.|Replace the generator before checking evidence.|The same model recovered when given better context.|Recovery proves the original retrieval was correct.
Group observed failures against user goals in real traces.|List only hypothetical model weaknesses.|Concrete examples tie categories to actual outcomes.|A broad topic list estimates observed impact.
Compare automated gates with independent human verdicts.|Let the gate certify itself on its tuning cases.|Independent cases expose overfitting and blind spots.|Self-consistency proves agreement with users.
Benchmark against a baseline, stage rollout and monitor.|Ship after a single successful demo.|Live failures can become future regression tests.|A successful demo establishes safety across traffic.
Check the harmed cohort against its own threshold before shipping.|Release solely on the overall gain.|A large group can mask losses in a smaller one.|Higher aggregate quality guarantees every target was met.`,
].map((block) => block && block.split('\n').map((row) => row.split('|')))

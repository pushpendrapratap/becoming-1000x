"""The visual stops of the Evals course: where narration pauses to look at the page.

This is data. narration.py uses it to decide where to pause and which text to leave out,
and images.py to cut the excerpts out of the pages.
"""

from typing import NamedTuple

LAST = -1  # as the last block: everything to the end of the page


class Stop(NamedTuple):
    title: str
    focus: str  # what to look for; spoken when the course pauses

    # What the picture shows, as (page, first block, last block). Pages count from 1 like in a
    # PDF viewer. Blocks count from 0 as in pdf_blocks.py. These blocks are not read aloud.
    ranges: list

    # Show the whole figure of this page instead of an excerpt of the ranges.
    figure_page: int | None = None


STOPS = [
    Stop(
        "The three gulfs",
        "Trace each arrow. Which gap would you investigate if the team cannot explain why users are unhappy?",
        [(28, 0, 1)],
        figure_page=28,
    ),
    Stop(
        "Analyze, measure, improve",
        "Follow one failure around the loop. Where does a fix turn into evidence?",
        [(35, 0, 0)],
        figure_page=35,
    ),
    Stop(
        "One model call",
        "Find the two message roles and the field that holds the answer.",
        [(43, 6, LAST), (44, 0, 1)],
    ),
    Stop(
        "Conversation history",
        "Which messages must survive for the follow-up to make sense?",
        [(45, 2, LAST)],
    ),
    Stop(
        "Embedding search",
        "Follow the query from embedding to the selected email. Where could the wrong context enter?",
        [(47, 2, LAST), (48, 0, 2)],
    ),
    Stop(
        "Calling a tool",
        "Separate the model decision from the code that actually executes the tool.",
        [(49, 3, LAST), (50, 0, LAST)],
    ),
    Stop(
        "The agent loop",
        "Locate the two ways the loop can stop. Why have a step limit?",
        [(52, 3, LAST), (53, 0, 1)],
    ),
    Stop(
        "A prompt template",
        "Find the boundary between the instructions, the email and the output contract.",
        [(56, 3, 9)],
    ),
    Stop(
        "Keyword search",
        "Identify the tokens used to rank the archive. How might a synonym change the result?",
        [(58, 0, 5)],
    ),
    Stop(
        "A tool schema",
        "Which arguments are mandatory? What does the schema leave unspecified?",
        [(59, 3, 3)],
    ),
    Stop(
        "Reasoning and acting",
        "Trace an action into an observation and then into the final answer.",
        [(60, 3, LAST), (61, 0, 6)],
    ),
    Stop(
        "An empirical eval loop",
        "Find the point where evidence changes the next round of tests.",
        [(69, 0, 1)],
        figure_page=69,
    ),
    Stop(
        "Inside error analysis",
        "Follow a single raw trace all the way to a named failure mode.",
        [(72, 0, LAST), (73, 0, 0)],
        figure_page=72,
    ),
    Stop(
        "Building synthetic queries",
        "Compare the two prompts. Which one chooses dimensions and which turns them into a request?",
        [(78, 2, 6), (78, 8, LAST), (79, 0, 5)],
    ),
    Stop(
        "From traces to open codes",
        "Try writing your own code for a row before reading the right column. Include the specific mistake.",
        [(82, 0, LAST), (83, 0, LAST), (84, 0, 7)],
    ),
    Stop(
        "A grouping prompt",
        "What decisions would you still reserve for the domain expert?",
        [(87, 3, 3)],
    ),
    Stop(
        "A trace by failure matrix",
        "Find the row with multiple failures. What would a single label hide?",
        [(90, 0, LAST)],
    ),
    Stop(
        "Collaborative labeling",
        "Find the independent work and the group discussion. Why must they happen in that order?",
        [(104, 0, LAST), (105, 0, 0)],
        figure_page=104,
    ),
    Stop(
        "Observed agreement",
        "Count matching labels, then divide by the number of items. Can two raters agree by chance?",
        [(105, 7, 8)],
    ),
    Stop(
        "Cohen’s kappa",
        "Subtract chance agreement from observed agreement. Divide by the room left above chance.",
        [(106, 3, 4), (106, 7, 7)],
    ),
    Stop(
        "Agreement in practice",
        "Find the diagonal. Of a hundred items, eighty-five match. Why does chance alone predict seventy-one?",
        [(107, 2, 8), (107, 12, 13), (107, 16, 16)],
    ),
    Stop(
        "Interpreting kappa",
        "Fourteen points above chance, divided by twenty-nine possible points, gives about zero point four eight.",
        [(108, 0, 0), (108, 4, 9)],
    ),
    Stop(
        "Kappa in Python",
        "Find the marginal counts and the check for a zero denominator.",
        [(110, 2, LAST), (111, 0, 2)],
    ),
    Stop(
        "More than two raters",
        "Notice how the observed and chance terms change for multiple reviewers.",
        [(111, 7, 8)],
    ),
    Stop(
        "Weighted kappa",
        "Where would you penalize a large disagreement more than a small one?",
        [(112, 3, 4)],
    ),
    Stop(
        "Krippendorff’s alpha",
        "One minus observed disagreement divided by expected disagreement. What happens at perfect agreement?",
        [(113, 3, 4)],
    ),
    Stop(
        "Persona rubric",
        "Decide whether the investor example passes before looking at the annotators’ votes.",
        [(116, 9, LAST), (117, 0, 2), (117, 5, 6)],
    ),
    Stop(
        "Clarifying a rubric",
        "Compare a pass and a fail for the same persona. Which specific words settle the borderline case?",
        [(120, 0, 14), (120, 17, LAST), (121, 0, 15)],
    ),
    Stop(
        "A failure taxonomy",
        "Pick a row. What evidence would let you detect this failure?",
        [(130, 2, 19)],
    ),
    Stop(
        "With and without references",
        "Compare both checks on the same row. Which needs a known answer?",
        [(134, 0, 17)],
    ),
    Stop(
        "Code or judge?",
        "Find a deterministic check and a case that needs judgment.",
        [(136, 0, 6)],
    ),
    Stop(
        "Building a judge",
        "Locate the human labels, the development loop and the final validation.",
        [(136, 8, 8)],
        figure_page=136,
    ),
    Stop(
        "Inside the judge prompt",
        "Find the criterion, the contrasting examples and the required verdict format.",
        [(138, 13, LAST), (139, 0, LAST), (140, 0, 4)],
    ),
    Stop(
        "Two kinds of judge accuracy",
        "Among real passes, how many pass the judge? Among real failures, how many does it reject?",
        [(142, 2, 4)],
    ),
    Stop(
        "Correcting a judge",
        "Trace the labeled test set and the unlabeled batch separately. Where do they meet?",
        [(144, 8, 8)],
        figure_page=144,
    ),
    Stop(
        "Corrected success rate",
        "Add specificity to the observed pass rate and subtract one. Divide by sensitivity plus specificity minus one. Check that denominator.",
        [(145, 4, 5), (145, 8, 8)],
    ),
    Stop(
        "How errors shift the estimate",
        "Find the row where the judge misses actual passes. Which way should the estimate move?",
        [(146, 0, 9)],
    ),
    Stop(
        "Bootstrap procedure",
        "Follow one resample through the correction. Find the two percentiles that bound the interval.",
        [(148, 0, LAST), (149, 0, 8)],
    ),
    Stop(
        "Bootstrap in Python",
        "Locate the resampling step and the guard against unstable denominators.",
        [(149, 12, LAST), (150, 0, LAST)],
    ),
    Stop(
        "Missing real passes",
        "Compare the raw and corrected curves as sensitivity falls. What happens to uncertainty?",
        [(152, 0, 1)],
        figure_page=152,
    ),
    Stop(
        "Passing real failures",
        "With low specificity, look for the curve that overstates success.",
        [(154, 0, 1)],
        figure_page=154,
    ),
    Stop(
        "When specificity is perfect",
        "The corrected rate becomes the observed rate divided by sensitivity. What happens when sensitivity gets small?",
        [(155, 5, 8)],
    ),
    Stop(
        "Group diversity",
        "Average cosine similarity across distinct pairs. Find how the code avoids counting a pair twice.",
        [(157, 3, 6), (157, 8, 12)],
    ),
    Stop(
        "Three levels of a conversation",
        "Start at the session and zoom in. At which level would you notice a forgotten preference?",
        [(164, 1, 2)],
        figure_page=164,
    ),
    Stop(
        "A simulated user",
        "Identify the persona and the rule that keeps the simulator in character.",
        [(171, 7, LAST), (172, 0, 0)],
    ),
    Stop(
        "Two-stage retrieval",
        "Find the broad candidate set and the smaller set sent to generation.",
        [(181, 0, 0)],
        figure_page=181,
    ),
    Stop(
        "Synthetic retrieval tests",
        "Which piece of evidence connects a generated question to its answer?",
        [(183, 2, 2)],
        figure_page=183,
    ),
    Stop(
        "Generating grounded questions",
        "Find the fact, the question and the source chunk.",
        [(183, 4, 5), (184, 0, 1)],
    ),
    Stop(
        "Filtering unrealistic queries",
        "Compare the high and low scores. Would a real user know the words in this question?",
        [(185, 8, LAST), (186, 0, 4)],
    ),
    Stop(
        "Precision and recall at k",
        "Both count relevant hits. Precision divides by the number retrieved. Recall divides by all relevant documents.",
        [(187, 2, 3), (187, 5, 5)],
    ),
    Stop(
        "Mean reciprocal rank",
        "Take the reciprocal of the first relevant rank for each query, then average. A miss contributes zero.",
        [(188, 2, 5)],
    ),
    Stop(
        "Discounted cumulative gain",
        "Each relevance score is divided by log base two of rank plus one. Watch the discount drop after rank one.",
        [(190, 0, 3), (190, 5, 5)],
        figure_page=190,
    ),
    Stop(
        "Normalized gain",
        "Divide actual gain by the gain from an ideal ordering. What does a score of one mean?",
        [(191, 1, 2)],
    ),
    Stop(
        "Overlapping chunks",
        "Follow one fact across a chunk boundary. What does overlap preserve?",
        [(193, 0, 0)],
        figure_page=193,
    ),
    Stop(
        "Tuning chunk size",
        "Choose a row before reading the conclusion. Which trade-off would change your choice?",
        [(194, 0, 7)],
    ),
    Stop(
        "Tool calling",
        "Follow the result back into the model. Who actually runs the tool?",
        [(202, 0, 1)],
        figure_page=202,
    ),
    Stop(
        "Four stages of a tool call",
        "Name the earliest stage that can fail even when the arguments are valid.",
        [(205, 1, 2)],
        figure_page=205,
    ),
    Stop(
        "Argument validation",
        "Find the date and agent fields. Which mistakes could still pass a type check?",
        [(207, 0, 2)],
    ),
    Stop(
        "Transition failures",
        "Read a row as the starting state. Which transition deserves a closer look at the underlying traces?",
        [(214, 1, 1)],
        figure_page=214,
    ),
    Stop(
        "Two evaluation jobs",
        "Compare what can block a release with what you discover only in production.",
        [(227, 0, 7)],
    ),
    Stop(
        "From change to deployment",
        "Find the release gate and the feedback path from live traffic.",
        [(228, 1, 1)],
        figure_page=228,
    ),
    Stop(
        "Testing different systems",
        "Which traditional assumptions become fragile when a prompt changes?",
        [(230, 0, LAST)],
    ),
    Stop(
        "Regression tests",
        "Pick one row and identify the input, reference and check.",
        [(233, 0, 13)],
    ),
    Stop(
        "A runtime guardrail",
        "Find the point where an unsafe draft is intercepted. What pattern could escape the check?",
        [(240, 2, LAST)],
    ),
    Stop(
        "Continuous improvement",
        "Follow a production failure back into a future regression test.",
        [(244, 0, 0)],
        figure_page=244,
    ),
    Stop(
        "Usability for reviewers",
        "Find one design choice that reduces memory load and one that prevents mistakes.",
        [(251, 0, LAST), (252, 0, 2)],
    ),
    Stop(
        "EvalGen",
        "Find what a reviewer needs to see to make one decision quickly.",
        [(255, 3, 3)],
        figure_page=255,
    ),
    Stop(
        "A raw tool result",
        "Imagine reviewing a hundred of these. What should the interface surface first?",
        [(263, 0, 0)],
    ),
    Stop(
        "One trace at a time",
        "Where are the evidence and the label? Count the actions for one review.",
        [(264, 0, LAST), (265, 0, 0)],
        figure_page=264,
    ),
    Stop(
        "Reviewing clusters",
        "What do these grouped traces share? Look for an exception.",
        [(266, 0, LAST), (267, 0, 1)],
        figure_page=266,
    ),
    Stop(
        "Detailed review",
        "Locate the evidence you would use to challenge a suggested label.",
        [(269, 0, LAST), (270, 0, 0)],
        figure_page=269,
    ),
    Stop(
        "DocWrangler",
        "Compare the source document with the extracted output.",
        [(272, 0, LAST), (273, 0, 0)],
        figure_page=272,
    ),
    Stop(
        "Improving the prompt",
        "Follow one correction from a review into the next prompt.",
        [(274, 0, LAST), (275, 0, 0)],
        figure_page=274,
    ),
    Stop(
        "Confidence from log probabilities",
        "Find the token that carries the decision. How is its probability turned into a confidence score?",
        [(304, 0, LAST), (305, 0, 0)],
        figure_page=304,
    ),
    Stop(
        "Bulk tagging",
        "Which exception would be costly to mislabel in a batch?",
        [(267, 2, 3)],
        figure_page=267,
    ),
    Stop(
        "Finding outliers",
        "Subtract the first quartile from the third. Look one and a half such ranges beyond the quartiles.",
        [(280, 7, 7)],
    ),
    Stop(
        "Prefix caching",
        "Find the longest identical prefix. Where should request-specific content go?",
        [(298, 0, 0)],
        figure_page=298,
    ),
    Stop(
        "Model cascades",
        "Follow a low-confidence case. Which model pays the extra cost?",
        [(301, 2, 2)],
        figure_page=301,
    ),
    Stop(
        "Asking for confidence",
        "Find where the model reports confidence. How would you test whether it is trustworthy?",
        [(305, 8, LAST), (306, 0, LAST)],
    ),
    Stop(
        "Choosing an intervention",
        "Pick the cheapest plausible fix for a failure, then check its data requirements.",
        [(313, 0, LAST), (314, 0, 6)],
    ),
    Stop(
        "Calibrating a cascade",
        "Trace the sorted examples to the threshold. What is the widest coverage that still meets your agreement target?",
        [(309, 0, 12)],
    ),
]

"""How each field is taught, and which field a book or a repository belongs to.

    NAMES       the fields, each with its name and one line for the learner
    guess       the field that a book or repository seems to belong to
    guidance    what the tutor is told about teaching it
    asking      the same about testing it
    domain      the short form, for a repository about something else than programming

Nobody remembers chemistry in another way than history, so every lesson asks, shows and repeats
alike. That part stands in tutor_prompts.py. What differs from field to field is what counts as
an explanation, which picture carries it, which mistakes are usual and how a claim is checked.
FIELDS holds exactly that. It is a well-founded design, not a proven recipe.

To change how a field is taught, edit its entry. To add one, add an entry and a text to
tests/fields/. The key is stored in people's editions, so an existing key cannot be renamed.
"""

import re
from typing import NamedTuple

import lesson_format


class Field(NamedTuple):
    name: str
    line: str  # for the learner, under "Taught as …"
    goal: str  # completes "The learner should be able to"
    arc: str  # the order in which one main idea is taught
    pictures: dict  # kind of scene -> what it shows in this field, the best kind first
    ask: str  # completes "Ask"
    never: str  # completes "Never"
    check: str
    also: str  # enough for the places where a text of another field turns to this one
    signals: str  # words that are typical of the field, for guess


# Some of each field's pictures are kinds that every version of Cadence can draw, so that
# something is left of the list when a newer kind is missing (_pictures).
#
# About the signals: a phrase is written with "_" between its words, and "*" at the end stands for
# any ending. A plural is found without being listed. A word may belong to several fields and then
# counts less for each. Leave out words that are common everywhere, such as "function" or "method",
# however typical they seem.
FIELDS = {
    "mathematics": Field(
        name="Mathematics",
        line="Why each step follows, with curves and derivations, and what breaks without a condition.",
        goal="say why each step follows and what breaks when a condition is dropped",
        arc="a puzzle; two examples and a non-example; the statement with all its conditions; the "
        "key idea in one sentence; the steps, each with its reason; then drop a condition",
        pictures={
            "derive": "the steps, each with its reason",
            "plot": "a curve while one number moves",
            "grid": "a matrix or a table of cases",
            "lab": "the hunt for a case that breaks the claim",
            "formula": "what each part of a statement means",
            "diagram": "layout down, which claim rests on which",
        },
        ask="why a step is allowed, or for an example that shows that a condition is needed",
        never="take examples for a proof, mix up a statement and its converse, or write “clearly”",
        check="Redo every step and every number yourself before you write it.",
        also="state every condition, give each step its reason and show one case where the claim fails",
        signals="""
            theorem lemma corollary proof prove conjecture axiom* postulate contradiction
            by_induction if_and_only_if iff there_exists counterexample integer whole_number
            rational_number irrational real_number natural_number complex_number prime_number prime
            divisor divisible divides odd_number even_number multiple_of fraction polynomial
            quadratic cubic coefficient derivative differentiable differentiat* continuous_function
            integral integrand antiderivative calculus limit_of converge* infinite_series
            power_series infinitely infinity infinitesimal matrix determinant eigen* linear_map
            linear_algebra linear_combination vector_space vector subspace subset orthogonal
            transpose bijecti* injective surjective isomorphi* homomorphi* abelian group_theory
            subgroup topolog* manifold metric_space cardinality countable uncountable supremum
            infimum epsilon theta modulo congruen* triangle circle polygon rectangle equilateral
            straight_line line_segment right_angle hypotenuse perpendicular parallel circumference
            radius diameter tangent cosine sine pythagor* euclid* geometr* algebra* trigonometr*
            logarithm exponent factorial permutation binomial combinatori* equation inequality
            absolute_value square_root parabola hyperbola ellipse quotient remainder numerator
            denominator arithmetic cartesian coordinate axis vertex vertices mathematic* probability
            is_equal_to hence function variable expression exercise
 """,
    ),
    "statistics-data": Field(
        name="Statistics and data",
        line="Predict the spread, watch many cases, then say how sure the conclusion is.",
        goal="say what chance alone would produce and how sure the conclusion is",
        arc="a decision; predict the spread; sample again and again; place the real result among "
        "the outcomes; conclude with its uncertainty and what the design allows",
        pictures={
            "dist": "single cases or repeated samples, with the observed one marked",
            "plot": "a density or fitted line while one number moves",
            "grid": "a two-by-two table of counts",
            "compare": "counts per thousand in both groups",
            "chart": "numbers from the source",
            "lab": "how the error shrinks with the sample",
        },
        ask="how often chance alone would give the result, or what else could explain it",
        never="read a p-value as the chance that a hypothesis is true, forget the base rate, or "
        "turn association into cause",
        check="Give sample size, unit and uncertainty with each result, or say that the source does not.",
        also="give counts out of a round number, sample size and uncertainty, and name another explanation",
        signals="""
            statistic* p_value confidence_interval null_hypothesis alternative_hypothesis
            hypothesis_test* standard_error standard_deviation deviation variance covariance
            sample_size random_sample sample sampling at_random by_chance average the_mean regress*
            correlat* confound* covariate posterior_distribution prior_distribution
            prior_probability likelihood bayes* estimator estimate outlier histogram percentile
            quantile quartile decile randomi* effect_size significance_level significance_test
            sampling_bias selection_bias median distribution data data_set dataset data_point
            scatter_plot scatterplot box_plot boxplot residual normal_distribution bell_curve
            gaussian poisson binomial probability degrees_of_freedom chi_square chi_squared t_test
            anova bootstrap* resampl* permutation_test false_positive false_negative base_rate
            survey poll pollster census respondent time_series seasonality autocorrelation
            imputation missing_value censored a_b_test multicollinearity logistic stratif*
            central_limit law_of_large margin_of_error interquartile skewed skewness data_frame
            dataframe data_analysis data_analyst data_science data_scientist visualization
            visualisation bar_chart spreadsheet column row intercept accuracy inference experiment
            predict prediction parameter variable percent frequency population plot tabulat*
 """,
    ),
    "physics-engineering": Field(
        name="Physics and engineering",
        line="Predict what happens, see the forces or flows, then read the equation off the picture.",
        goal="name the principle behind a situation and turn words into picture, graph and equation",
        arc="a situation; predict; watch it; draw forces or flows; the principle and its assumptions; "
        "the equation, read off the picture; a limiting case. A design also has a requirement and "
        "a price",
        pictures={
            "sim": "let it run, change one value",
            "plot": "a quantity over time or distance",
            "scale": "its size beside known things",
            "derive": "from the balance to the equation",
            "diagram": "one body and what acts on it",
            "lab": "which quantity matters most",
            "figure": "the real apparatus",
        },
        ask="which way it goes before anything is calculated, or for an estimate",
        never="say that motion needs a force, read a graph as a path, or leave out units",
        check="Check units, a limiting case and the size of the number. Say where the law stops.",
        also="give units with every number, name the assumptions of each law and try a limiting case",
        signals="""
            physics physicist engineer engineering mechanics mechanical velocity speed accelerat*
            momentum inertia torque newton joule watt kilowatt kelvin voltage volt ampere amp ohm
            resistor capacitor inductor transistor diode circuit semiconductor electric electrical
            electricity magnet* electromagnet* wavelength frequency oscillat* resonan* amplitude
            pendulum gravity gravitation* friction drag buoyan* pressure viscosity viscous turbulen*
            laminar fluid thermodynamic* entropy heat temperature thermal photon quantum relativity
            relativistic planck einstein galileo neutron electron atom particle spacetime galaxy
            telescope planet comet orbit* satellite astronom* cosmolog* black_hole kinetic_energy
            potential_energy kinetic energy refraction diffraction optic* wave laser strain tensile
            elastic* stiffness stress beam girder truss bending shear bearing gear piston turbine
            steam engine motor valve pump compressor aerodynamic* airfoil rocket thrust propeller
            steel concrete alloy weld* machining machine actuator sensor servo control_loop
            feedback_loop free_body dimensional_analysis kilogram metre meter kilometre per_second
            square_metre equation mass weight force motion vibration damping damper spring load
            geolog* tectonic volcan* earthquake magma sediment* erosion atmosphere climate gas
            liquid vapour vapor metal apparatus
 """,
    ),
    "computer-systems": Field(
        name="Computer systems",
        line="Break the simple design, follow messages and queues through a failure, then name the "
        "price of the fix.",
        goal="predict what the system does under failure, load and bad timing, and what a guarantee costs",
        arc="the simplest design; break it; add one mechanism; trace the worst order of events; "
        "state what always stays true; name the price",
        pictures={
            "sequence": "messages between machines, and the one that gets lost",
            "track": "a log, queue or memory as it fills",
            "timeline": "one request in milliseconds",
            "sim": "a backlog under load",
            "nest": "from the cluster down to one record",
            "scale": "how far apart memory, disk and network are",
            "diagram": "layout states, what one machine can be in",
            "compare": "two designs in the same failure",
        },
        ask="what survives when a machine stops between two named steps",
        never="take a timeout for proof of a crash, assume that clocks agree, or state a guarantee "
        "without the failures it covers",
        check="Replay each trace step by step. What a vendor claims stays the vendor's claim.",
        also="show the order of the messages, break it once and name the failures a guarantee covers",
        signals="""
            replica replication replicate quorum consensus leader_election follower partition
            partitioned latency throughput linearizab* serializab* eventual_consistency
            eventually_consistent strong_consistency write_ahead deadlock mutex semaphore
            race_condition page_fault page_table virtual_memory kernel scheduler thread queue buffer
            cache caching cached cache_line cache_miss packet tcp udp http https dns tls ssl socket
            ip_address router bandwidth round_trip shard sharding idempoten* failover fault_toleran*
            node cluster load_balanc* load file_system filesystem disk ssd database sql query row
            column transaction commit rollback isolation_level snapshot checkpoint log_file broker
            consumer_group kafka message_queue message_broker pub_sub publish* subscriber
            stream_processing event_stream event_driven batch_processing microservice
            service_discovery kubernetes container docker virtual_machine hypervisor
            operating_system linux unix cpu gpu ram memory register interrupt system_call syscall
            timeout retry backoff heartbeat backpressure server client request deploy deployment
            downtime availability uptime observability outage incident crash paxos raft vector_clock
            clock_skew distributed_system* distributed scalab* scaling parallel concurren*
            garbage_collection b_tree bloom_filter columnar data_warehouse data_lake data_pipeline
            data etl schema storage backup cloud hardware machine infrastructure aws azure network
            networking browser website internet encrypt* cryptograph* attacker vulnerabilit* malware
            authenticat* firewall protocol policy software code layer benchmark byte megabyte
            gigabyte terabyte millisecond
 """,
    ),
    "programming-design": Field(
        name="Programming and software design",
        line="Run code in your head line by line, then choose between designs.",
        goal="run the code in their head and choose between two designs",
        arc="predict what it prints; run it line by line; explain why; change one line; write a "
        "variant. For a design: the pain, the change, its cost and when to leave it out",
        pictures={
            "trace": "the program line by line with its variables",
            "code": "the few lines that decide",
            "track": "an array, a stack, or two names for one list",
            "diagram": "layout down for calls, otherwise who refers to whom",
            "sequence": "calls between objects",
            "compare": "two designs after the same change",
        },
        ask="for the output, or which line breaks after a given change",
        never="treat a variable as an equation, blur copy and reference, or praise a pattern "
        "without its cost",
        check="Work through each listing by hand before you say what it prints.",
        also="let the learner predict what the code does, then run it line by line",
        signals="""
            programming program programmer compiler compile compile_time runtime run_time refactor*
            unit_test test_suite test_driven test_case interface inherit* subclass superclass
            base_class polymorphi* encapsulat* recursion recursive recursively iterator iterate
            closure pointer async asynchronous await exception try_catch stack_trace call_stack
            stack_overflow stack repository pull_request code_review codebase source_code
            line_of_code dependency_injection design_pattern big_o data_structure linked_list
            hash_table hash_map binary_tree binary_search tree type_system type_annotation
            static_typing strongly_typed debugger debugging debug breakpoint bug error_message
            return return_value object_oriented functional_programming immutab* mutable mutation
            pure_function boolean string array list_comprehension for_loop while_loop loop syntax
            semicolon python java javascript typescript rust golang ruby haskell kotlin scala php
            html css git commit merge_conflict framework library_function module namespace package
            import constructor instantiat* class_name method_call function_call function argument
            parameter input output api sdk null undefined enum struct generics developer legacy_code
            technical_debt coupling cohesion abstraction domain_driven bounded_context singleton
            middleware dependency linter continuous_integration algorithm sorted sorting integer
            software code variable expression operator execute yield
 """,
    ),
    "ai-ml": Field(
        name="AI and machine learning",
        line="From data and objective to the held-out test, and what the metric misses.",
        goal="connect data, objective, model and test, and predict how the system fails",
        arc="the task and a simple baseline; the data; what is minimised; watch it learn; the "
        "held-out test; a case it gets wrong; what the score hides",
        pictures={
            "plot": "training and validation loss over time",
            "grid": "attention, or what was mistaken for what",
            "dist": "scores of single cases on both sides of a threshold",
            "track": "tokens arriving one by one",
            "compare": "two systems on the same test",
            "chart": "results from the source",
            "diagram": "the whole pipeline, once",
        },
        ask="what went wrong, given two loss curves, or where test data leaked into training",
        never="judge a model by its training loss, or say that it understands or wants something",
        check="A score needs its data set, its split and a baseline. “Best so far” needs a date.",
        also="name data, objective and held-out test, and show one case that the model gets wrong",
        signals="""
            neural_network neural deep_learning machine_learning gradient_descent gradient
            backpropagat* loss_function training_loss validation_loss overfit* underfit* regulariz*
            regularis* dropout training_data training_set training trained validation_set test_set
            held_out embedding transformer attention attention_head token tokeniz* tokenis*
            language_model llm gpt bert chatgpt openai prompt prompting few_shot zero_shot
            in_context chain_of_thought hallucinat* fine_tun* finetun* pretrain* pre_train*
            foundation_model model reinforcement_learning rlhf reward policy_gradient q_learning
            classifier classification softmax sigmoid relu epoch mini_batch batch_size learning_rate
            benchmark inference hyperparameter* parameter convolution* diffusion_model generative
            autoencoder latent logits perplexity ground_truth label labeled labelled supervised
            unsupervised annotat* feature_engineering random_forest decision_tree gradient_boosting
            support_vector nearest_neighbor nearest_neighbour k_means clustering precision recall
            f_score confusion_matrix accuracy retrieval_augmented rag vector_database retriever
            rerank* quantization quantized distillation lora kv_cache pytorch tensorflow
            hugging_face cuda gpu model_weights weight layer network hidden_layer hidden_unit
            activation pixel image input output predict prediction eval llm_as_judge guardrail
            artificial_intelligence computer_vision object_detection speech_recognition
            natural_language chatbot leaderboard ai ai_agent agentic dataset data multimodal
 """,
    ),
    "biology": Field(
        name="Biology",
        line="From what is observed down to the parts and their actions, and back up.",
        goal="explain what is observed by its parts, what they do and how they are arranged",
        arc="the phenomenon; predict; the parts; each step as an action; link molecule, cell and "
        "organism; disturb one part; what is not known",
        pictures={
            "nest": "from the organism down to a protein",
            "sequence": "which part acts on which, in order",
            "track": "a strand while it is read or copied",
            "diagram": "layout cycle or states, with an action on every arrow",
            "plot": "a population or a concentration over time",
            "sim": "growth, loss and feedback",
            "figure": "the real structure",
        },
        ask="what changes first when one part is blocked",
        never="give a cell or evolution a purpose, or draw an arrow without saying what happens",
        check="Name the organism. Mark a gap in the explanation as unknown instead of filling it.",
        also="say what each part does to the next and what changes when one part is blocked",
        signals="""
            biolog* cell cellular membrane protein amino_acid gene genome genomic genetic dna rna
            mrna enzyme receptor ligand mitochondri* chromosome chloroplast ribosome nucleus
            cytoplasm organelle mutation mutant allele natural_selection evolution evolve evolved
            evolutionary darwin species organism genus phylogen* ancestor descendant offspring
            hereditary heredity inherit* extinct extinction predator prey habitat ecosystem ecolog*
            biodiversity photosynthe* metaboli* neuron synap* axon hormone antibod* antigen immune
            lymphocyte t_cells b_cells bacteria bacterium bacterial virus viral microbe microbial
            microbiome fungi fungus mushroom parasite host pathogen transcription phenotype genotype
            heterozyg* homozyg* mendel* signaling_pathway signalling_pathway mitosis meiosis
            cell_division stem_cell embryo* tissue organ muscle skin plant tree root seed seedling
            flower fruit pollen pollinat* soil forest insect mammal bird fish reptile vertebrate
            invertebrate animal larva larvae egg wing feather crispr pcr sequencing glucose sugar
            nutrient blood brain wild wildlife breed breeding population climate
 """,
    ),
    "medicine": Field(
        name="Medicine",
        line="Patients first: which finding tells two similar conditions apart, and why.",
        goal="recognise a condition and tell it apart from those that look like it",
        arc="a patient; predict the candidates; the finding that separates them; the mechanism; a "
        "twin case with another answer; what it changes in the treatment",
        pictures={
            "compare": "conditions that look alike, finding by finding",
            "dist": "a thousand people, who has it and who tests positive",
            "timeline": "the course of the illness",
            "diagram": "layout down, the next question to ask",
            "sequence": "the mechanism step by step",
            "figure": "what the image shows",
        },
        ask="which finding separates two causes, or what a new result changes",
        never="stop at the first diagnosis that fits, ignore how common a disease is, or advise "
        "the learner about their own health",
        check="Give a dose only as the source states it, and a guideline with its year.",
        also="start from a patient, name the finding that separates look-alikes and give no personal advice",
        signals="""
            medicine medical medication patient diagnos* symptom clinical clinically clinician
            clinic physician doctor nurse hospital prognosis etiolog* aetiolog* pathophysiolog*
            pathogenesis patholog* therapy therapeutic treatment dose dosage drug pharmac* syndrome
            chronic acute lesion biopsy placebo clinical_trial mortality morbidity incidence
            prevalence screening contraindicat* surgery surgical surgeon infection infectious
            antibiotic* blood_pressure hypertension diabetes diabetic insulin cancer tumor tumour
            carcinoma metasta* chemotherapy radiotherapy stroke heart_failure heart_attack
            heart_disease heart_rate cardiac cardio* coronary artery vein pulmonary lung pneumonia
            asthma fever cough sputum edema oedema swelling bleeding hemorrhag* haemorrhag*
            inflammat* sepsis anemia anaemia thrombo* anticoagula* anesthe* anaesthe* kidney renal
            liver hepatic spleen stomach bowel intestin* gastrointestinal abdominal gland throat
            vaccin* epidemi* outbreak cholera plague malaria tubercul* guideline adverse_event
            side_effect emergency_department emergency_room intensive_care radiograph x_ray ct_scan
            mri ultrasound ecg comorbid* relapse remission palliative dementia disease illness
            disorder health healthcare sick sickness pain headache pulse appetite diet cure
            convalesc* wound injury fracture blood bone skin immune virus pregnan*
            physical_examination anatom* death study
 """,
    ),
    "chemistry": Field(
        name="Chemistry",
        line="What you see, what the particles do and the symbols, one after another.",
        goal="move between what is seen, what the particles do and the symbols",
        arc="a change that can be seen; predict; what the particles do; only then the symbols; "
        "count atoms and charge; change one condition",
        pictures={
            "sim": "amounts while the reaction runs",
            "derive": "balancing, one element at a time",
            "plot": "energy or amount along the reaction",
            "compare": "before and after: seen, particles, symbols",
            "scale": "how strong or how small",
            "diagram": "where electrons or ions go",
            "figure": "a structure",
        },
        ask="for the particles before and after, or which way a change shifts the reaction",
        never="say that breaking a bond releases energy or that equilibrium means standstill, or "
        "give a recipe for a dangerous substance",
        check="Atoms and charge must balance. Give states, units and conditions.",
        also="say what the particles do before you write symbols, and balance atoms and charge",
        signals="""
            chemistry chemical chemist molecule molecular atom atomic ion ionic covalent
            chemical_bond hydrogen_bond electron proton valence oxidation oxidi* redox mole molar
            molarity reagent reactant catalys* cataly* chemical_equilibrium reaction_rate reaction
            activation_energy acid acidic alkaline ph solvent solute solution dissolv* solubility
            soluble aqueous dilute concentration orbital isomer* polymer* monomer enthalpy
            exothermic endothermic gibbs periodic_table precipitat* titrat* stoichiometr* compound
            substance mixture hydrogen oxygen carbon nitrogen sodium potassium chlorine chloride
            sulfur sulphur sulfuric calcium carbonate hydroxide oxide zinc copper iron platinum
            silver aluminium aluminum lithium salt anion cation electroly* electrode anode cathode
            distillation distilled evaporat* boil boiling_point melt melting_point flame burn
            combustion corro* rust bubble powder chromatograph* spectroscop* alkane alkene benzene
            ester ketone aldehyde amine alcohol functional_group nucleophil* electrophil*
            hydrocarbon crystal lattice metal gas gases liquid le_chatelier laboratory energy
            temperature
 """,
    ),
    "economics-finance": Field(
        name="Economics and finance",
        line="Run the model: move one curve, follow the money, see where the assumptions fail.",
        goal="run a model in their head and say where its assumptions end",
        arc="a decision with a stake; predict; who gains from what; the graph, one curve at a "
        "time; a shock; its second-round effect; where the assumptions fail",
        pictures={
            "plot": "curves, then the one that shifts",
            "sim": "a stock and its flow, such as debt and deficit",
            "compare": "who gains and who pays, or a balance sheet",
            "timeline": "payments over the years",
            "dist": "how incomes or returns are spread",
            "chart": "figures from the source",
            "lab": "a price, a rate or a term that the learner sets",
        },
        ask="what happens a year after a shock, or whether a curve moved",
        never="mix up debt and deficit or nominal and real, pass a model off as an observation, or "
        "give investment advice",
        check="Redo the sums, date the figures, and keep what is apart from what should be.",
        also="say who pays and who gains, what the model assumes and what happens after the first effect",
        signals="""
            economy economic economist demand_curve supply_curve supply_and_demand aggregate_demand
            demand_for demand elasticity marginal_cost marginal opportunity_cost gdp inflation
            deflation interest_rate rate_of_interest central_bank monetary fiscal deficit surplus
            subsid* tax taxation incentive externalit* utility_function monopol* oligopol* cash_flow
            cash balance_sheet income_statement income equity bond stock_market stock share_price
            shareholder dividend valuation portfolio hedge hedging yield coupon maturity asset
            liabilit* debt credit creditor loan lender borrower mortgage bank banker banking revenue
            profit tariff trade trading export import exchange_rate currency dollar euro
            labor_market labour_market labour labor unemployment employment employer wage household
            consumer producer buyer seller buy sell rent market commodity merchant investor
            investment invest fund capital_market human_capital saving consumption recession
            business_cycle keynes* adam_smith macroeconom* microeconom* pareto game_theory nash
            auction arbitrage volatility discount_rate present_value risk_premium diversif* price
            pricing scarcity scarce wealth poverty money fee accounting accountant ledger
            depreciation pension retire* budget financial finance insurance purchasing_power
            bankrupt* insolven* welfare great_depression percent return
 """,
    ),
    "history-biography": Field(
        name="History and biography",
        line="Weigh the sources: who said it, when, and what speaks against it.",
        goal="weigh accounts and give an answer that new evidence could change",
        arc="one question; only the background it needs; two or three sources that disagree; who "
        "wrote each, when and why; predict, then weigh; an answer for now",
        pictures={
            "argument": "the answer with its sources for and against",
            "passage": "a source, word by word",
            "timeline": "what overlapped and what came first",
            "compare": "two accounts of the same event",
            "figure": "a map or a document",
            "diagram": "layout hub, the forces that met in one event",
        },
        ask="how far to trust a source, given who wrote it and when",
        never="give a large event one cause, judge by hindsight, or invent quotations, motives or thoughts",
        check="Say who makes each claim, when only one account exists and where historians disagree.",
        also="say who reports it and when, and give what speaks against it",
        signals="""
            histor* century decade empire emperor imperial dynast* reign reigned kingdom king queen
            prince princess duke palace castle knight throne treaty revolution revolutionar* war
            battle army troops soldier colonial colony colonist* monarch* parliament republic senate
            governor archive chronicle* memoir diary was_born born died eldest youngest apprentice*
            biograph* ancient medieval renaissance antiquity independence siege conquest conquer*
            invasion invade* old_year nobility aristocra* peasant slave slavery abolition pope
            church bishop monaster* crusade christian* islam* catholic protestant ottoman roman rome
            greek persia* byzantine mongol tsar nazi* hitler stalin napoleon* soviet communis*
            world_war cold_war civil_war regiment admiral navy fleet captain voyage exile exiled
            assassinat* rebellion rebels uprising coup succession heir ruler ruled province merchant
            frontier tribe eyewitness contemporaries archaeolog* archeolog* excavat* tomb
            inscription manuscript president prime_minister statesman politic* his_father her_father
            his_mother her_mother his_wife her_husband his_brother his_son married settlers nation
            civili* great_depression government
 """,
    ),
    "philosophy-ethics": Field(
        name="Philosophy and ethics",
        line="Rebuild the argument at its strongest, then test it on hard cases.",
        goal="rebuild an argument fairly and say which premise they would give up",
        arc="a dilemma; take a side; premises and conclusion; the strongest objection; the reply; "
        "a new case; take a side again",
        pictures={
            "argument": "premises, objection and reply",
            "passage": "the sentence on which the argument turns",
            "compare": "positions against cases",
            "diagram": "layout down, what follows from what",
        },
        ask="for the hidden premise, or for a case in which the principle gives a terrible result",
        never="give a view that the author only raises as the author's own, take valid for true, or "
        "call an open question settled",
        check="Name who holds each position. Whether it follows is one question, whether it is "
        "true another.",
        also="state premises and conclusion, then the strongest objection to them",
        signals="""
            philosoph* premise argument conclusion objection moral morality morally ethic ethical
            ethically virtue duty obligation consequentialis* utilitarian* deontolog* epistemolog*
            epistemic metaphysic* ontolog* free_will determinism freedom consciousness conscious
            justified_belief thought_experiment a_priori a_posteriori necessary_and_sufficient
            normative good_life kant kantian aristotle aristotelian plato platonic socrates hume
            descartes cartesian nietzsche wittgenstein hegel heidegger spinoza leibniz searle stoic
            stoicism epictetus seneca marcus_aurelius epicur* existentialis* existence exist sartre
            camus skeptic* sceptic* fallacy soul truth true false belief intuition validity
            proposition reasoning doctrine phenomenolog* dialectic* categorical_imperative trolley
            permissible impermissible justice human_nature happiness pleasure paradox absurd
            virtue_ethics rationality mind theolog* god divine wisdom meaning_of_life blame promise
            ought wrong autonomy dignity suffering therefore hence claim
 """,
    ),
    "psychology-social": Field(
        name="Psychology and social science",
        line="Guess the result, see the study and its size, then weigh other explanations.",
        goal="tell finding, method and explanation apart, and name a rival explanation",
        arc="predict the result; who did what with whom; the result and its size; two "
        "explanations; whether it was repeated; for whom it may not hold",
        pictures={
            "dist": "how far two groups overlap",
            "compare": "the conditions side by side",
            "diagram": "the third factor behind both",
            "plot": "the effect over time or dose",
            "chart": "results from the source",
        },
        ask="which control is missing, or what else would give the same result",
        never="apply an average to one person, call a single study proof, or diagnose the learner",
        check="Give sample, design, size of the effect and replication, or say that the source does not.",
        also="give the study, its sample and size of effect, and a rival explanation",
        signals="""
            psycholog* participant experiment experimenter experimental control_group
            control_condition behavior behaviour behavioral behavioural cognition cognitive emotion
            emotional personality motivation perception memory bias heuristic attachment
            conditioning reinforcement stimulus stimuli social_norm survey questionnaire respondent
            self_report* replication replicate priming mental mental_health therapist therapy
            culture cultural sociolog* anthropolog* ethnograph* in_group out_group freud piaget
            kahneman tversky milgram bystander conformity obedience stereotype* prejudice
            self_esteem introver* extraver* extrover* temperament childhood child children parent
            adult teenager adolescen* infant anxiety anxious fear afraid anger angry feel feeling
            dream depression depressed trauma stress well_being happiness decision_making attention
            working_memory subconscious unconscious dissonance loss_aversion framing nudge
            social_class inequality gender ethnic* qualitative undergraduate laboratory iq
            twin_studies mind brain belief habit willpower researcher study classroom curriculum
            pedagog* pupil social societ* psychiatr* peers
 """,
    ),
    "law-policy": Field(
        name="Law and public policy",
        line="Apply the rule to facts, argue both sides, change one fact.",
        goal="apply a rule to facts and argue both sides",
        arc="the facts; the question; predict; the rule and its parts; apply each part; the other "
        "side; change one fact. For a policy: who gains, who pays and what the evidence says",
        pictures={
            "argument": "the claim, its elements and the replies",
            "passage": "the exact words of the rule",
            "compare": "two cases and the fact that separates them",
            "diagram": "layout down, one test after another",
            "timeline": "the procedure",
            "nest": "from the constitution down to a clause",
        },
        ask="what changes when one fact changes, or for the best point of the other side",
        never="take a side remark for the decision, mix up what is legal and what is right, or "
        "give legal advice",
        check="Quote the rule with its country and its date, and say that it may have changed.",
        also="quote the rule with country and date, apply it to facts and give the other side",
        signals="""
            law legal legally lawyer attorney court statute statutory plaintiff defendant claimant
            claim ruling appeal appellate jurisdiction constitution constitutional amendment
            contract tort liability liable negligen* precedent legislat* regulation regulator
            regulatory judge judgment judgement jury juries counsel policy_maker* policymaker*
            public_policy policy compliance clause enforcement enforceable prosecut* criminal crime
            felony guilty verdict testimony witness burden_of_proof reasonable_person duty_of_care
            injunction breach supreme_court justice dissent tribunal arbitration treaty congress
            senate federal due_process equal_protection free_speech copyright patent trademark
            intellectual_property antitrust gdpr lawful unlawful illegal lawsuit litiga* settlement
            tenant landlord zoning human_rights civil_rights property_rights article bill ministry
            minister council committee municipal election voter vote citizen resident consent
            authority reform politic* democra* party parties agreement obey penalty punish* offence
            offense theft murder sentenc* police prison government evidence
 """,
    ),
    "literature-arts": Field(
        name="Literature and the arts",
        line="Notice one striking detail, hold two readings, and go back to the work.",
        goal="notice a pattern in a work and defend a reading of it",
        arc="the passage or picture first; what strikes you; the pattern and where it breaks; two "
        "readings; the evidence for each; back to the whole",
        pictures={
            "passage": "the words that carry the effect",
            "compare": "two readings and what each rests on",
            "timeline": "when things happen and when they are told",
            "figure": "one part of a picture at a time",
            "argument": "a reading and its evidence",
            "diagram": "layout hub, how the others stand to one figure",
        },
        ask="which word breaks the pattern, or what is lost when it is replaced",
        never="give one hidden meaning, retell the plot instead of reading, or take the narrator "
        "for the author",
        check="Quote exactly, and only what stands in the source. Call a reading a reading.",
        also="start from an exact quotation and give two readings with their evidence",
        signals="""
            novel novelist poem poet poetry poetic narrator narrative narration protagonist
            antagonist hero heroine metaphor simile imagery image stanza rhyme rhymed iamb* sonnet
            irony ironic symbolis* genre tragedy tragic comedy comic prose verse motif allegor*
            brushstroke* brush canvas painting painter painted sculpture sculptor composition melody
            harmony chord rhythm tempo symphony sonata composer orchestra opera music musical
            musician dance dancer playwright drama dramatic theatre theater actor actress scene
            dialogue shakespeare* hamlet point_of_view aesthetic* beauty beautiful masterpiece
            literary literature fiction fictional short_story story tale reader writer plot artist
            artistic artwork work_of_art art_history museum gallery exhibition portrait landscape
            pigment photograph film cinema screenplay gothic baroque impressionis* modernis*
            romantic romanticism critic close_reading he_said she_said i_said said_he replied cried
            exclaimed whispered nodded sighed murmured shrugged smiled laughed frowned his_eyes
            her_eyes her_hair her_voice his_voice her_face his_face glanced stared mr mrs lady
            gentleman my_dear lyric song noun verb his_father her_father his_mother her_mother
            his_wife her_husband
 """,
    ),
    "practical-skills": Field(
        name="Practical skills and business",
        line="One move at a time: a weak and a strong example, then an if-then plan of your own.",
        goal="use one move in their own situation and know when it fails",
        arc="a situation they know; predict; a weak and a strong example; the principle; try it; "
        "an if-then plan; where it does not work",
        pictures={
            "compare": "a weak and a strong version of the same move",
            "diagram": "layout down for a decision, cycle for a habit",
            "passage": "the exact words to say",
            "timeline": "the first weeks",
            "sim": "small steps that add up",
        },
        ask="what to do in a new situation, or for an if-then plan of their own",
        never="promise a result, take a success story for proof, or present an author's own "
        "framework as research",
        check="Say what the advice rests on, and which failures are missing from the story.",
        also="show a weak and a strong version of the move and say when it fails",
        signals="""
            habit productiv* goal routine skill beginner advice lesson mistake improve plan
            leadership manager manage team feedback negotiat* customer startup founder entrepreneur*
            strategy strategic career mindset procrastinat* you_should checklist meeting marketing
            success successful coach coaching mentor boss colleague coworker* employee hiring resume
            brand sale sell selling buy prospects pitch competitor market_share product_market
            business_model business company ceo executive stakeholder* delegat* prioriti* to_do_list
            deadline calendar time_management willpower self_discipline self_improvement workout
            exercise recipe ingredients cook* bake baking oven dough flour butter knead simmer
            vegetable kitchen garden gardening soil knit* sew* chess player sport step_by_step
            practise practice practicing practising rehears* conversation listening confidence
            public_speaking presentation persuasi* persuade communicat* relationship friend
            parenting personal_finance kpi okr agile scrum project_management roadmap landing_page
            write_down try_it try_this every_day every_morning every_evening every_week yourself
            your_life your_career your_team ask_yourself motivation pricing market client schedule
            meditat* posture training tool persever* punctual* usability user_experience
 """,
    ),
    "general": Field(
        name="General",
        line="Each section is taught by what it holds: a process, a quantity, an argument or a story.",
        goal="explain each idea and say where it stops being true",
        arc="decide by what the section holds. A process: what happens when one step fails. A "
        "quantity: predict, then change it. An argument: its premises and its strongest rival. A "
        "period or a life: who says so and what overlapped. A skill: a weak and a strong example",
        pictures={},
        ask="what would happen in a case that the source does not mention",
        never="state an opinion of the author as a fact",
        check="Say who makes a claim and what it rests on.",
        also="",
        signals="",
    ),
}

PAPER = (
    "This is a research paper. Go from its question to a guess at the main result, then method, "
    "result, a rival explanation and what it cannot decide. Tie every number to its table or page. "
    "The abstract is a claim, not the evidence. Say when a figure is redrawn."
)

MOST_PICTURES = 5  # of a field in one request, whose general part explains every kind anyway

GENERAL = "general"
PROGRAMMING = "programming-design"

NAMES = {key: (field.name, field.line) for key, field in FIELDS.items()}


# ---- What the tutor is told


def guidance(k, second=None, paper=False):
    """How to teach a text of field k that also touches the field second.

    An unknown key, which a newer or older Cadence may have stored, is taught the general way.
    """
    k = k if k in FIELDS else GENERAL
    field = FIELDS[k]
    pictures = _pictures(field)
    lines = [
        f"THE FIELD: {field.name}",
        "",
        f"The learner should be able to {field.goal}.",
        f"For each main idea: {field.arc}.",
        *([f"Pictures, best first: {pictures}."] if pictures else []),
        f"Ask {field.ask}.",
        f"Never {field.never}.",
        field.check,
    ]
    if second in FIELDS and second != k and FIELDS[second].also:
        lines.append(f"Where it turns to {_in_a_sentence(second)}, {FIELDS[second].also}.")
    if paper:
        lines.append(PAPER)
    return "\n".join(lines)


def asking(k, second=None):
    """What the tutor is told about testing a text of field k that also touches the field second."""
    k = k if k in FIELDS else GENERAL
    field = FIELDS[k]
    lines = [
        f"THE FIELD: {field.name}",
        "",
        f"The learner should be able to {field.goal}.",
        f"Ask {field.ask}.",
        field.check,
    ]
    if second in FIELDS and second != k and FIELDS[second].also:
        lines.append(f"Where it turns to {_in_a_sentence(second)}, {FIELDS[second].also}.")
    return "\n".join(lines)


def domain(k):
    """What the tutor is told about a repository whose code is about the field k."""
    if k not in FIELDS or k in (GENERAL, PROGRAMMING):
        return ""
    return (
        f"The code is about {_in_a_sentence(k)}. Explain a word or an idea of that field the first "
        f"time the code depends on it, with a small example. Where the code rests on it, "
        f"{FIELDS[k].also}."
    )


def _pictures(field):
    """The kinds of scene that suit a field best, of those that this version can draw."""
    kinds = [kind for kind in field.pictures if kind in lesson_format.KINDS][:MOST_PICTURES]
    return "; ".join(f"{kind} ({field.pictures[kind]})" for kind in kinds)


def _in_a_sentence(k):
    name = FIELDS[k].name
    return name if name.startswith("AI") else name[0].lower() + name[1:]


# ---- Guessing the field

# The text is judged by stretches of about a page that are spread over the whole of it. That takes
# the same time for a book of any length, and one chapter about something else counts only once.
STRETCH = 1800  # characters
STRETCHES = 240

# How many different signals a page holds on average, where a signal shared by n fields counts 1/n.
# In whole books the field itself has 5 to 8, and the others 1 to 2 by chance.
ENOUGH = 2.0  # before a field is named at all
LEAST = 4.0  # in the whole text, because on a single page two or three can be there by chance
AHEAD = 1.3  # how many times as many as the next field
ALSO = 0.5  # the share of the first field's signals that makes another one the second
TITLE = 1.5  # what a signal in the title adds
# A signal counts in whole numbers, divided at the end. Python walks a set of words in another order
# each time it starts, and a sum of fractions would differ with that in its last digits.
WHOLE = 60  # can be shared by up to six fields
# Every repository speaks of servers, caches and requests, so these words say less about it.
SYSTEMS_IN_CODE = 0.5

PAPER_OPENING = 4_000  # characters, which hold the abstract and the start of the introduction
LONGEST_PAPER = 250_000
PAPER_OPENS = """
    abstract|this paper|this article|this study|this work|we propose|we present|we introduce|we show
    |we find|we found|we report|we argue|we study|our results|our findings|our method
    """.replace("\n    ", "").split("|")
PAPER_HAS = """
    references|et al|doi|arxiv|related work|prior work|previous work|figure 1|fig. 1|table 1
    |limitations|future work|appendix|acknowledg
    """.replace("\n    ", "").split("|")

OLD_YEAR = re.compile(r"\b(?:in|by|of|since|until|from|around|to|and) 1[0-9]\d\d\b(?! (?:bytes|ms))")
CAMEL_CASE = re.compile(r"(?<=[a-z])(?=[A-Z])")


def guess(title, text, code):
    """The field that a book or repository seems to belong to.

        k       its key, or "general" when that is not clear
        name    its name for people
        sure    whether the signs are clear
        second  another field it touches, or the best guess when it is not sure. Can be missing
        paper   whether it is a research paper rather than a book

    title may be empty. text is the whole text in reading order. Of a repository, whose code says
    little about its subject, text holds the documents and the names of the files.
    """
    scores = _scores(title, text, code)
    enough = max(ENOUGH, LEAST / len(_stretches(text)))
    if code:
        scores["computer-systems"] *= SYSTEMS_IN_CODE
        scores[PROGRAMMING] = 0
    first, second, third = sorted(scores, key=lambda k: -scores[k])[:3]
    ahead = scores[first] >= enough and scores[first] >= AHEAD * scores[second]
    if code:
        return _answer(PROGRAMMING, True, first if ahead else None)
    # Two fields that are both far ahead of every other one are what the book is about.
    both = scores[second] >= enough and scores[second] >= AHEAD * scores[third]
    if not ahead and not both:
        # A word or two can be there by chance, so they are no guess at all.
        likely = scores[first] >= enough / 2 and scores[first] > scores[second]
        return _answer(GENERAL, False, first if likely else None, _is_paper(text))
    touches = scores[second] >= max(enough, ALSO * scores[first])
    return _answer(first, True, second if touches else None, _is_paper(text))


def _is_paper(text):
    """Whether this is a research paper: it says so at its start and has the usual sections.

    A book can have an abstract or a list of references too, but it is longer.
    """
    opening, text = text[:PAPER_OPENING].lower(), text.lower()
    return (
        len(text) < LONGEST_PAPER
        and sum(sign in opening for sign in PAPER_OPENS) >= 2
        and sum(sign in text for sign in PAPER_HAS) >= 2
    )


def _answer(k, sure, second=None, paper=False):
    answer = dict(k=k, name=FIELDS[k].name, sure=sure, paper=paper)
    return answer | dict(second=second) if second else answer


def _scores(title, text, code=False):
    """{key: how many signals of that field a page of the text holds on average}"""
    totals = dict.fromkeys(FIELDS, 0)
    known = {}  # word -> (its signals, the phrases it begins), looked up once per text
    stretches = _stretches(text)
    for stretch in stretches:
        if code:
            stretch = CAMEL_CASE.sub(" ", stretch)
        for signal in _signals_in(stretch, known):
            for k, share in SIGNALS[signal].items():
                totals[k] += share
    in_title = dict.fromkeys(FIELDS, 0)
    for signal in _signals_in(title, known):
        for k, share in SIGNALS[signal].items():
            in_title[k] += share
    return {k: (totals[k] / len(stretches) + TITLE * in_title[k]) / WHOLE for k in FIELDS}


def _stretches(text):
    count = min(STRETCHES, max(1, round(len(text) / STRETCH)))
    if count < STRETCHES:
        return [text[len(text) * n // count : len(text) * (n + 1) // count] for n in range(count)]
    starts = [(len(text) - STRETCH) * n // (count - 1) for n in range(count)]
    return [text[start : start + STRETCH] for start in starts]


def _signals_in(text, known):
    """The different signals in a text. A word and its plural are the same signal."""
    text = OLD_YEAR.sub(" old year ", text.lower())
    words = [singular(word) for word in re.findall(r"[a-z]+", text)]
    found = set()
    for place, word in enumerate(words):
        if word not in known:
            known[word] = _look_up(word)
        signals, phrases = known[word]
        found.update(signals)
        for phrase in phrases:
            if words[place : place + len(phrase)] == phrase:
                found.add(" ".join(phrase))
    return found


def singular(word):
    """Close enough: what comes out need not be a word, as long as it is the same both times."""
    if len(word) > 4 and word.endswith("ies"):
        return word[:-3] + "y"
    if len(word) > 3 and word.endswith("s") and not word.endswith(("ss", "us", "is")):
        return word[:-1]
    return word


def _look_up(word):
    signals = [word] if word in SIGNALS else []
    signals += [
        word[:size] + "*" for size in range(SHORTEST_BEGINNING, len(word) + 1)
        if word[:size] + "*" in SIGNALS
    ]
    return signals, PHRASES.get(word, ())


def _collect():
    """({signal: {key: its share}}, {word: phrases that begin with it}) from the table."""
    fields_of = {}
    for k, field in FIELDS.items():
        words = [" ".join(map(singular, signal.split("_"))) for signal in field.signals.split()]
        for signal in dict.fromkeys(words):
            fields_of.setdefault(signal, []).append(k)
    signals = {signal: {k: WHOLE // len(keys) for k in keys} for signal, keys in fields_of.items()}
    phrases = {}
    for signal in signals:
        words = signal.split()
        if len(words) > 1:
            phrases.setdefault(words[0], []).append(words)
    return signals, phrases


SIGNALS, PHRASES = _collect()
SHORTEST_BEGINNING = min(len(signal) - 1 for signal in SIGNALS if signal.endswith("*"))

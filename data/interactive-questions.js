// Questions for the tap-based types (see js/interactive.js). The generators get
// new numbers every time; the fixed ones are original wording.

const int = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const sample = (list, n) => list.map((v) => [Math.random(), v]).sort((a, b) => a[0] - b[0]).slice(0, n).map((p) => p[1]);
const money = (pence) => (pence / 100).toFixed(2);
const blank = (value) => ({ a: String(value) });

// ---------- Money (Unit 1) tables ----------

function bankStatement() {
  const start = int(8, 40) * 25, wages = int(12, 36) * 25, rent = int(8, 20) * 25, sale = int(4, 30) * 5, phone = int(2, 8) * 6;
  const b1 = start + wages, b2 = b1 - rent, b3 = b2 + sale, b4 = b3 - phone;
  return {
    type: "table",
    prompt: "Complete the balance column on this bank statement.",
    columns: ["Item", "Paid in (£)", "Paid out (£)", "Balance (£)"],
    rows: [["Starting balance", "", "", String(start)], ["Wages", String(wages), "", blank(b1)], ["Rent", "", String(rent), blank(b2)], ["Sold a bike", String(sale), "", blank(b3)], ["Phone bill", "", String(phone), blank(b4)]],
    explanation: `Add money paid in and take away money paid out, one line at a time: ${b1}, ${b2}, ${b3}, ${b4}.`,
  };
}

function payslip() {
  const rate = int(10, 16), hours = int(30, 38), extra = int(2, 8) , over = rate * 3 / 2;
  const basic = rate * hours, overtime = over * extra;
  return {
    type: "table",
    prompt: `Complete this pay slip. Overtime is paid at time and a half, and the basic rate is £${rate} an hour.`,
    columns: ["Pay", "Hours", "Rate (£)", "Amount (£)"],
    rows: [["Basic", String(hours), String(rate), blank(basic)], ["Overtime", String(extra), blank(over), blank(overtime)], ["Total", "", "", blank(basic + overtime)]],
    explanation: `Basic: ${hours} × ${rate} = ${basic}. Overtime rate: ${rate} × 1.5 = ${over}. Overtime: ${extra} × ${over} = ${overtime}. Total: ${basic + overtime}.`,
  };
}

function receipt() {
  const items = sample([["Bread", 135], ["Milk", 155], ["Eggs", 210], ["Rice", 125], ["Apples", 180], ["Cheese", 265]], 3).map(([name, price]) => ({ name, price, qty: int(2, 4) }));
  const total = items.reduce((s, i) => s + i.price * i.qty, 0);
  const note = total < 1000 ? 1000 : 2000;
  return {
    type: "table",
    prompt: `Complete the receipt. She pays with a £${note / 100} note.`,
    columns: ["Item", "Number", "Price each (£)", "Cost (£)"],
    rows: [...items.map((i) => [i.name, String(i.qty), money(i.price), blank(money(i.price * i.qty))]), ["Total", "", "", blank(money(total))], ["Change", "", "", blank(money(note - total))]],
    explanation: `${items.map((i) => `${i.name}: ${i.qty} × £${money(i.price)} = £${money(i.price * i.qty)}`).join(". ")}. Total £${money(total)}, change £${money(note - total)}.`,
  };
}

function energyBillTable() {
  const units = int(2, 9) * 50, price = int(24, 32), days = 30, standing = int(4, 6) * 10;
  const used = units * price, fixed = days * standing;
  return {
    type: "table",
    prompt: "Complete this electricity bill. Give the costs in pounds.",
    columns: ["Charge", "Amount", "Price", "Cost (£)"],
    rows: [["Electricity used", `${units} units`, `${price}p per unit`, blank(money(used))], ["Standing charge", `${days} days`, `${standing}p per day`, blank(money(fixed))], ["Total", "", "", blank(money(used + fixed))]],
    explanation: `${units} × ${price}p = £${money(used)}. ${days} × ${standing}p = £${money(fixed)}. Total £${money(used + fixed)}.`,
  };
}

// ---------- other Maths ----------

function orderNumbers() {
  const base = int(2, 8);
  const values = [`-${int(6, 12)}`, `-${int(1, 5)}`, `0.${base}`, `0.${base}5`, `${int(1, 4)}.0${int(1, 9)}`];
  return {
    type: "order",
    prompt: "Put these numbers in order, smallest first.",
    items: values.slice().sort((a, b) => Number(a) - Number(b)),
    explanation: "Negative numbers come first (the bigger the digit after the minus, the smaller the number). Compare decimals one place at a time.",
  };
}

function matchFractions() {
  const all = [["1/2", "50%"], ["1/4", "25%"], ["3/4", "75%"], ["1/5", "20%"], ["2/5", "40%"], ["3/5", "60%"], ["1/10", "10%"], ["7/10", "70%"], ["9/20", "45%"]];
  return { type: "match", prompt: "Match each fraction to its percentage.", pairs: sample(all, 4), explanation: "Make the bottom number 100: for example 2/5 = 40/100 = 40%." };
}

function matchUnits() {
  const n = int(2, 9);
  const pairs = sample([[`${n} m`, `${n * 100} cm`], [`${n} km`, `${n * 1000} m`], [`${n} cm`, `${n * 10} mm`], [`${n}.5 kg`, `${n * 1000 + 500} g`], [`${n}.5 litres`, `${n * 1000 + 500} ml`], [`${n} hours`, `${n * 60} minutes`]], 4);
  return { type: "match", prompt: "Match each measurement to the one that is the same size.", pairs, explanation: "1 m = 100 cm, 1 km = 1000 m, 1 cm = 10 mm, 1 kg = 1000 g, 1 litre = 1000 ml, 1 hour = 60 minutes." };
}

function functionTable() {
  const m = int(2, 6), c = int(1, 9);
  return {
    type: "table",
    prompt: `Complete the table for the rule: multiply by ${m}, then add ${c}.`,
    columns: ["Input", "Output"],
    rows: [["1", blank(m + c)], ["3", blank(3 * m + c)], ["5", blank(5 * m + c)], [blank(8), String(8 * m + c)]],
    explanation: `Forwards: × ${m} then + ${c}. To go backwards, take away ${c} then divide by ${m}.`,
  };
}

function recipeTable() {
  const flour = int(2, 6) * 50, eggs = int(1, 3), milk = int(2, 6) * 60;
  return {
    type: "table",
    prompt: "Scale up this pancake recipe.",
    columns: ["Ingredient", "For 4 people", "For 8 people", "For 12 people"],
    rows: [["Flour (g)", String(flour), blank(flour * 2), blank(flour * 3)], ["Eggs", String(eggs), blank(eggs * 2), blank(eggs * 3)], ["Milk (ml)", String(milk), blank(milk * 2), blank(milk * 3)]],
    explanation: "8 people is double the recipe and 12 people is three times it.",
  };
}

function probabilityTable() {
  const a = int(1, 3), b = int(2, 4), c = 10 - a - b;
  return {
    type: "table",
    prompt: "A spinner lands on red, blue or green. Complete the table.",
    columns: ["Colour", "Probability", "Expected times in 50 spins"],
    rows: [["Red", `0.${a}`, blank(a * 5)], ["Blue", `0.${b}`, blank(b * 5)], ["Green", blank(`0.${c}`), blank(c * 5)]],
    explanation: `The probabilities add to 1, so green is 0.${c}. Expected number = probability × 50.`,
  };
}

// ---------- Science calculations ----------

function speedTable() {
  const rows = sample([["Walker", 2], ["Runner", 5], ["Cyclist", 8], ["Car", 20], ["Train", 40]], 3).map(([who, speed]) => ({ who, speed, time: int(3, 12) * 5 }));
  return {
    type: "table",
    prompt: "Complete the table. Use distance = speed × time.",
    columns: ["Who", "Speed (m/s)", "Time (s)", "Distance (m)"],
    rows: rows.map((r, i) => [r.who, i === 1 ? blank(r.speed) : String(r.speed), i === 2 ? blank(r.time) : String(r.time), i === 0 ? blank(r.speed * r.time) : String(r.speed * r.time)]),
    explanation: "distance = speed × time, speed = distance ÷ time, time = distance ÷ speed.",
  };
}

function circuitTable() {
  const rows = sample([["Lamp", 6, 2], ["Heater", 12, 3], ["Motor", 9, 3], ["Buzzer", 3, 1], ["Fan", 12, 2], ["Kettle", 230, 10]], 3);
  return {
    type: "table",
    prompt: "Complete the table. Use power = voltage × current.",
    columns: ["Device", "Voltage (V)", "Current (A)", "Power (W)"],
    rows: rows.map(([name, v, i]) => [name, String(v), String(i), blank(v * i)]),
    explanation: rows.map(([name, v, i]) => `${name}: ${v} × ${i} = ${v * i} W`).join(". ") + ".",
  };
}

const gen = (id, topicId, grade, hint, generate) => ({ id, topicId, grade, hint, generate });

export const INTERACTIVE_GENERATORS = [
  gen("t-bank", "maths-6", "GG", "Work down the statement one line at a time.", bankStatement),
  gen("t-payslip", "maths-6", "DD", "Time and a half means 1.5 times the normal rate.", payslip),
  gen("t-receipt", "maths-6", "FF", "Cost = number × price each.", receipt),
  gen("t-energy", "maths-6", "DD", "Work in pence, then divide by 100.", energyBillTable),
  gen("t-order-numbers", "maths-1", "FF", "Picture a number line.", orderNumbers),
  gen("t-match-fractions", "maths-1", "FF", "Percent means out of 100.", matchFractions),
  gen("t-function", "maths-2", "EE", "Follow the rule. To find an input, undo it.", functionTable),
  gen("t-recipe", "maths-3", "FF", "How many lots of 4 people are there?", recipeTable),
  gen("t-units", "maths-4", "FF", "Think how many small units make one big one.", matchUnits),
  gen("t-probability", "maths-5", "DD", "All the probabilities add to 1.", probabilityTable),
  gen("t-speed", "science-3", "EE", "Cover the one you want: distance = speed × time.", speedTable),
  gen("t-power", "science-5", "FF", "Multiply voltage by current.", circuitTable),
];

// ---------- fixed questions ----------

const match = (id, topicId, grade, prompt, pairs, explanation) => ({ id, topicId, grade, type: "match", prompt, pairs, explanation });
const order = (id, topicId, grade, prompt, items, explanation) => ({ id, topicId, grade, type: "order", prompt, items, explanation });

export const INTERACTIVE_QUESTIONS = [
  // Science 1: basis of life
  match("t-s1a", "science-1", "FF", "Match each part of a cell to its job.", [["Nucleus", "Controls the cell"], ["Mitochondria", "Releases energy in respiration"], ["Cell membrane", "Controls what goes in and out"], ["Chloroplast", "Carries out photosynthesis"]], "Plant cells have chloroplasts; animal cells do not."),
  match("t-s1b", "science-1", "DD", "Match each enzyme to what it breaks down.", [["Amylase", "Starch"], ["Protease", "Protein"], ["Lipase", "Fats"]], "Amylase makes sugars, protease makes amino acids, lipase makes fatty acids and glycerol."),
  order("t-s1c", "science-1", "FF", "Put these in order, smallest first.", ["Cell", "Tissue", "Organ", "Organ system", "Organism"], "Cells make tissues, tissues make organs, organs make systems."),
  order("t-s1d", "science-1", "EE", "Put the parts food passes through in order.", ["Mouth", "Oesophagus", "Stomach", "Small intestine", "Large intestine"], "Most digested food is absorbed in the small intestine."),
  // Science 2: chemistry
  match("t-s2a", "science-2", "FF", "Match each particle to its charge.", [["Proton", "Positive"], ["Electron", "Negative"], ["Neutron", "No charge"]], "Protons and neutrons are in the nucleus; electrons are around it."),
  match("t-s2b", "science-2", "FF", "Match each method to what it separates.", [["Filtration", "Sand from water"], ["Evaporation", "Salt from salty water"], ["Distillation", "Pure water from sea water"], ["Chromatography", "Dyes in an ink"]], "Choose the method from how the substances differ."),
  order("t-s2c", "science-2", "EE", "Put the steps for getting pure salt from rock salt in order.", ["Crush the rock salt", "Stir it into warm water", "Filter out the sand and grit", "Evaporate the water", "Collect the salt crystals"], "Dissolve, filter, then evaporate."),
  // Science 3: forces and space
  match("t-s3a", "science-3", "FF", "Match each quantity to its unit.", [["Force", "newton (N)"], ["Speed", "metres per second (m/s)"], ["Mass", "kilogram (kg)"], ["Energy", "joule (J)"]], "Weight is a force, so it is measured in newtons."),
  order("t-s3b", "science-3", "FF", "Put these planets in order from the Sun, nearest first.", ["Mercury", "Venus", "Earth", "Mars", "Jupiter"], "After Jupiter come Saturn, Uranus and Neptune."),
  order("t-s3c", "science-3", "DD", "Put these in order of size, smallest first.", ["Moon", "Earth", "Sun", "Solar System", "Galaxy"], "Our galaxy is the Milky Way."),
  // Science 4: continuity of life, bonding and resources
  match("t-s4a", "science-4", "DD", "Match each genetics word to its meaning.", [["Gene", "A section of DNA with a code"], ["Allele", "A version of a gene"], ["Genotype", "The alleles an organism has"], ["Phenotype", "What the organism is like"]], "A dominant allele shows even if there is only one copy."),
  match("t-s4b", "science-4", "DD", "Match each type of bonding to what happens.", [["Ionic", "Electrons are transferred"], ["Covalent", "Electrons are shared"], ["Metallic", "Positive ions in a sea of electrons"]], "Ionic: metal with non-metal. Covalent: non-metals."),
  order("t-s4c", "science-4", "EE", "Put the stages of natural selection in order.", ["Individuals in a species vary", "Some are better suited to survive", "Those survivors reproduce", "They pass on their helpful alleles", "The feature becomes more common"], "This repeats over many generations."),
  // Science 5: radioactivity, electricity and energy
  match("t-s5a", "science-5", "DD", "Match each radiation to what stops it.", [["Alpha", "A sheet of paper"], ["Beta", "A few millimetres of aluminium"], ["Gamma", "Thick lead or concrete reduces it"]], "Alpha is the least penetrating; gamma is the most."),
  match("t-s5b", "science-5", "FF", "Match each electrical quantity to its unit.", [["Current", "amp (A)"], ["Voltage", "volt (V)"], ["Resistance", "ohm (Ω)"], ["Power", "watt (W)"]], "An ammeter measures current; a voltmeter measures voltage."),
  order("t-s5c", "science-5", "DD", "Put the energy stages of a coal power station in order.", ["Coal is burned", "Water is heated into steam", "Steam turns a turbine", "The turbine turns a generator", "Electricity goes to the grid"], "Chemical energy ends up being transferred electrically."),
  // English: spelling, punctuation and vocabulary
  match("t-e1a", "english-1", "FF", "Match each word to its meaning.", [["there", "in that place"], ["their", "belonging to them"], ["they're", "they are"]], "The apostrophe in they're stands for the missing letter a."),
  match("t-e1b", "english-1", "FF", "Match each word class to an example.", [["Noun", "mountain"], ["Verb", "scramble"], ["Adjective", "slippery"], ["Adverb", "carefully"]], "Nouns name, verbs do, adjectives describe nouns, adverbs describe verbs."),
  order("t-e1c", "english-1", "EE", "Put the words in order to make a correct sentence.", ["Although it was raining,", "the group", "carried on walking", "until they reached", "the summit."], "The opening clause is followed by a comma, then the main clause."),
  // English: nonfiction
  match("t-e2a", "english-2", "DD", "Match each persuasive technique to an example.", [["Rhetorical question", "Who wouldn't want that?"], ["Direct address", "You can change this today."], ["Rule of three", "It's quick, cheap and easy."], ["Statistic", "Nine out of ten agreed."]], "Name the technique, then say what it makes the reader think or feel."),
  match("t-e2b", "english-2", "FF", "Match each sentence to fact or opinion words.", [["Snowdon is in Wales.", "Fact: it can be checked"], ["Wales has the best views.", "Opinion: a judgement"], ["You should visit soon.", "Advice: tells you what to do"]], "A fact can be proved; an opinion is what someone thinks."),
  // English: fiction
  match("t-e3a", "english-3", "DD", "Match each clue to what you can infer.", [["Her hands would not stop shaking.", "She is nervous"], ["He slammed the door behind him.", "He is angry"], ["They kept checking the clock.", "They are impatient"], ["She hummed as she walked.", "She is content"]], "Infer means work out what is not said directly, using the clue."),
  order("t-e3b", "english-3", "EE", "Put the usual parts of a story in order.", ["Opening: we meet the character", "A problem appears", "Tension builds", "The climax", "The ending settles things"], "Writers sometimes change this order for effect."),
  // English: devices
  match("t-e4a", "english-4", "FF", "Match each device to an example.", [["Simile", "The lake was like glass"], ["Metaphor", "The lake was a mirror"], ["Personification", "The wind whispered"], ["Onomatopoeia", "The twig snapped with a crack"]], "A simile uses like or as; a metaphor says it is the thing."),
  match("t-e4b", "english-4", "DD", "Match each device to an example.", [["Alliteration", "Slowly the silver stream"], ["Repetition", "Never, never again"], ["Hyperbole", "I've told you a million times"], ["Oxymoron", "A deafening silence"]], "Say what effect the device has, not only its name."),
  // English: poetry
  match("t-e5a", "english-5", "DD", "Match each poetry word to its meaning.", [["Stanza", "A group of lines"], ["Rhyme", "Matching end sounds"], ["Enjambment", "A sentence runs over the line end"], ["Caesura", "A pause in the middle of a line"]], "Link the form to the feeling it creates."),
  // English: An Inspector Calls
  match("t-e7a", "english-7", "FF", "Match each character to who they are.", [["Arthur Birling", "Factory owner"], ["Sheila", "Birling's daughter"], ["Eric", "Birling's son"], ["Gerald", "Sheila's fiancé"]], "Mrs Birling is the mother; the Inspector is called Goole."),
  match("t-e7b", "english-7", "DD", "Match each character to what they did to Eva Smith.", [["Mr Birling", "Sacked her from his factory"], ["Sheila", "Had her dismissed from a shop"], ["Gerald", "Kept her as a mistress, then left"], ["Mrs Birling", "Refused her help from a charity"]], "Eric got her pregnant and took stolen money to support her."),
  order("t-e7c", "english-7", "DD", "Put these events from the play in order.", ["The family celebrate an engagement", "The Inspector arrives", "Gerald admits knowing Daisy Renton", "Eric's part is revealed", "The Inspector leaves", "The telephone rings with news"], "The final phone call starts the whole thing again, for real."),
];

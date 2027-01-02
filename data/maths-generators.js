// Templated Maths questions: each "generator" produces a fresh, randomised
// question every time it's called, so the same generator never shows the
// same numbers twice in a row. This is what gives Maths near-unlimited
// variety, on top of the hand-written questions in maths.js. Numbers are
// deliberately constrained so answers always come out clean (whole numbers
// or simple fractions) — no messy recurring decimals.
//
// Each generator's `generate()` returns a question in the same shape as a
// hand-written one (type/prompt/accept-or-options/explanation); app code
// tags on a stable `id` and the topic info, same as static questions.

import { rectangleDiagram, cuboidDiagram, rightTriangleDiagram } from "./diagrams.js";

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function choice(arr) {
  return arr[randomInt(0, arr.length - 1)];
}

function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b);
}

function ordinal(n) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// ---------- maths-1: Number ----------

function percentOfGenerator() {
  const percent = choice([5, 10, 15, 20, 25, 30, 40, 50, 60, 75]);
  let base, value;
  do {
    base = randomInt(2, 40) * 10;
    value = (percent * base) / 100;
  } while (!Number.isInteger(value));
  return {
    type: "short",
    prompt: `Work out ${percent}% of ${base}.`,
    accept: [String(value)],
    mistakes: [{ answer: base - value, cause: "Found what is left after taking the percentage away." }], explanation: `${percent}% of ${base} = (${percent}/100) × ${base} = ${value}.`,
  };
}

function roundingGenerator() {
  const whole = randomInt(1, 20);
  const d1 = randomInt(0, 9);
  const d2 = randomInt(0, 9);
  const d3 = randomInt(1, 9);
  const number = Number(`${whole}.${d1}${d2}${d3}`);
  const rounded = Number(number.toFixed(2));
  return {
    type: "short",
    prompt: `Round ${number} to 2 decimal places.`,
    accept: [rounded.toFixed(2), String(rounded)],
    explanation: `The third decimal digit is ${d3}, so round the second decimal ${d3 >= 5 ? "up" : "down (it stays the same)"}: ${number} → ${rounded.toFixed(2)}.`,
  };
}

function standardFormGenerator() {
  const intPart = randomInt(1, 9);
  const decDigit = randomInt(0, 9);
  const exponent = randomInt(3, 6);
  const c = `${intPart}.${decDigit}`;
  const ordinary = (intPart * 10 + decDigit) * Math.pow(10, exponent - 1);
  return {
    type: "short",
    prompt: `Write ${c} × 10^${exponent} as an ordinary number.`,
    accept: [String(ordinary)],
    explanation: `Multiplying by 10^${exponent} moves the decimal point ${exponent} places to the right: ${c} → ${ordinary}.`,
  };
}

// ---------- maths-2: Algebra ----------

function solveLinearGenerator() {
  const a = randomInt(2, 6);
  let x = randomInt(-9, 9);
  if (x === 0) x = 2;
  const b = randomInt(-15, 15);
  const c = a * x + b;
  const bStr = b >= 0 ? `+ ${b}` : `− ${Math.abs(b)}`;
  const cStr = c >= 0 ? String(c) : `−${Math.abs(c)}`;
  return {
    type: "short",
    prompt: `Solve ${a}x ${bStr} = ${cStr}. Find x.`,
    accept: [String(x), `x=${x}`],
    mistakes: [{ answer: (c + b) / a, cause: "Added instead of subtracting (or the reverse) when rearranging." }, { answer: c - b, cause: "Stopped before dividing by the number in front of x." }], explanation: `${a}x ${bStr} = ${cStr} → ${a}x = ${c - b} → x = ${c - b} ÷ ${a} = ${x}.`,
  };
}

function nthTermGenerator() {
  const a = randomInt(2, 6);
  const b = randomInt(-5, 10);
  const k = randomInt(4, 12);
  const value = a * k + b;
  const bStr = b >= 0 ? `+ ${b}` : `− ${Math.abs(b)}`;
  return {
    type: "short",
    prompt: `The nth term of a sequence is ${a}n ${bStr}. Find the ${ordinal(k)} term.`,
    accept: [String(value)],
    explanation: `Substitute n = ${k}: ${a} × ${k} ${bStr} = ${value}.`,
  };
}

function expandSimplifyGenerator() {
  const c = randomInt(3, 6);
  const d = randomInt(1, 9);
  const e = randomInt(1, c - 1);
  const constant = c * d;
  const coeff = c - e;
  const coeffStr = coeff === 1 ? "x" : `${coeff}x`;
  const eStr = e === 1 ? "x" : `${e}x`;
  return {
    type: "short",
    prompt: `Expand and simplify ${c}(x + ${d}) − ${eStr}.`,
    accept: [`${coeffStr}+${constant}`],
    mistakes: [{ answer: `${coeffStr}+${d}`, cause: "Only multiplied the first term in the bracket." }], explanation: `${c}(x + ${d}) = ${c}x + ${constant}. Then ${c}x + ${constant} − ${eStr} = ${coeffStr} + ${constant}.`,
  };
}

// ---------- maths-3: Ratio & Proportion ----------

function shareRatioGenerator() {
  const p = randomInt(1, 6);
  const q = randomInt(1, 6);
  const unit = randomInt(2, 20);
  const amount = (p + q) * unit;
  const larger = Math.max(p, q) * unit;
  return {
    type: "short",
    prompt: `Share £${amount} in the ratio ${p}:${q}. What is the larger share, in pounds?`,
    accept: [String(larger), `£${larger}`],
    mistakes: [{ answer: Math.min(p, q) * unit, cause: "Gave the smaller share, not the larger one." }, { answer: unit, cause: "Found one part but didn't multiply up." }], explanation: `Total parts = ${p + q}. One part = £${amount} ÷ ${p + q} = £${unit}. Larger share = ${Math.max(p, q)} × £${unit} = £${larger}.`,
  };
}

function percentChangeGenerator() {
  const increase = Math.random() < 0.5;
  const percent = choice([5, 10, 15, 20, 25, 30, 40, 50]);
  let base, changeAmt;
  do {
    base = randomInt(2, 40) * 10;
    changeAmt = (percent * base) / 100;
  } while (!Number.isInteger(changeAmt));
  const result = increase ? base + changeAmt : base - changeAmt;
  return {
    type: "short",
    prompt: `${increase ? "Increase" : "Decrease"} £${base} by ${percent}%.`,
    accept: [String(result), `£${result}`],
    mistakes: [{ answer: changeAmt, cause: "Found the percentage but didn't add it on or take it off." }, { answer: increase ? base - changeAmt : base + changeAmt, cause: "Increased when it should be decreased, or the reverse." }], explanation: `${percent}% of ${base} = ${changeAmt}. ${base} ${increase ? "+" : "−"} ${changeAmt} = ${result}.`,
  };
}

function speedGenerator() {
  const time = randomInt(2, 8);
  const speed = randomInt(20, 80);
  const distance = speed * time;
  return {
    type: "short",
    prompt: `A car travels ${distance} miles in ${time} hours. What is its average speed in mph?`,
    accept: [String(speed)],
    mistakes: [{ answer: distance * time, cause: "Multiplied instead of dividing distance by time." }], explanation: `Speed = distance ÷ time = ${distance} ÷ ${time} = ${speed} mph.`,
  };
}

// ---------- maths-4: Geometry & Measures ----------

function rectangleAreaGenerator() {
  const l = randomInt(3, 20);
  const w = randomInt(2, 15);
  const area = l * w;
  return {
    type: "short",
    prompt: `Find the area of a rectangle with length ${l}cm and width ${w}cm.`,
    image: rectangleDiagram(l, w),
    accept: [String(area), `${area}cm2`, `${area}cm^2`],
    mistakes: [{ answer: 2 * (l + w), cause: "Found the perimeter, not the area." }, { answer: l + w, cause: "Added the sides instead of multiplying." }], explanation: `Area = length × width = ${l} × ${w} = ${area}cm².`,
  };
}

function cuboidVolumeGenerator() {
  const l = randomInt(2, 10);
  const w = randomInt(2, 10);
  const h = randomInt(2, 10);
  const vol = l * w * h;
  return {
    type: "short",
    prompt: `Find the volume of a cuboid with length ${l}cm, width ${w}cm and height ${h}cm.`,
    image: cuboidDiagram(l, w, h),
    accept: [String(vol), `${vol}cm3`, `${vol}cm^3`],
    mistakes: [{ answer: l + w + h, cause: "Added the sides instead of multiplying." }, { answer: l * w, cause: "Only used two of the three dimensions." }], explanation: `Volume = length × width × height = ${l} × ${w} × ${h} = ${vol}cm³.`,
  };
}

const PYTHAGOREAN_TRIPLES = [
  [3, 4, 5],
  [6, 8, 10],
  [5, 12, 13],
  [8, 15, 17],
  [7, 24, 25],
  [9, 12, 15],
  [20, 21, 29],
];

function pythagorasGenerator() {
  const [a, b, c] = choice(PYTHAGOREAN_TRIPLES);
  const scale = randomInt(1, 3);
  const sa = a * scale;
  const sb = b * scale;
  const sc = c * scale;
  return {
    type: "short",
    prompt: `A right-angled triangle has shorter sides ${sa}cm and ${sb}cm. Find the length of the hypotenuse.`,
    image: rightTriangleDiagram(sb, sa),
    accept: [String(sc), `${sc}cm`],
    mistakes: [{ answer: sa + sb, cause: "Added the two sides without squaring them." }, { answer: sc * sc, cause: "Forgot to square root at the end." }], explanation: `By Pythagoras' theorem: ${sa}² + ${sb}² = ${sa * sa} + ${sb * sb} = ${sc * sc}. The square root of ${sc * sc} is ${sc}cm.`,
  };
}

// ---------- maths-5: Probability & Statistics ----------

function meanGenerator() {
  const n = randomInt(4, 6);
  const nums = Array.from({ length: n }, () => randomInt(1, 20));
  let total = nums.reduce((s, x) => s + x, 0);
  const remainder = total % n;
  if (remainder !== 0) {
    nums[n - 1] += n - remainder;
    total = nums.reduce((s, x) => s + x, 0);
  }
  const mean = total / n;
  return {
    type: "short",
    prompt: `Find the mean of these numbers: ${nums.join(", ")}.`,
    accept: [String(mean)],
    mistakes: [{ answer: total, cause: "Added up but didn't divide." }], explanation: `Total = ${nums.join(" + ")} = ${total}. Divide by ${n} numbers: ${total} ÷ ${n} = ${mean}.`,
  };
}

function rangeGenerator() {
  const n = randomInt(4, 6);
  const nums = Array.from({ length: n }, () => randomInt(1, 30));
  const range = Math.max(...nums) - Math.min(...nums);
  return {
    type: "short",
    prompt: `Find the range of these numbers: ${nums.join(", ")}.`,
    accept: [String(range)],
    mistakes: [{ answer: Math.max(...nums), cause: "Gave the largest number instead of the difference." }], explanation: `Range = largest − smallest = ${Math.max(...nums)} − ${Math.min(...nums)} = ${range}.`,
  };
}

function probabilityGenerator() {
  const colorPairs = [
    ["red", "blue"],
    ["green", "yellow"],
    ["black", "white"],
    ["orange", "purple"],
  ];
  const [colorA, colorB] = choice(colorPairs);
  const countA = randomInt(2, 8);
  const countB = randomInt(2, 8);
  const total = countA + countB;
  const g = gcd(countA, total);
  const simplified = `${countA / g}/${total / g}`;
  return {
    type: "short",
    prompt: `A bag has ${countA} ${colorA} balls and ${countB} ${colorB} balls. What is the probability of picking a ${colorA} ball? Give your answer as a fraction in simplest form.`,
    accept: [simplified],
    mistakes: [{ answer: `${countA}/${countB}`, cause: "Compared one colour with the other, not with the total." }], explanation: `${countA} ${colorA} out of ${total} total balls = ${countA}/${total}${g > 1 ? `, which simplifies to ${simplified}` : ""}.`,
  };
}

// ---------- maths-6: Money & Finance (Unit 1) ----------
// All sums are done in whole pence so the answers are exact.

const pounds = (pence) => (pence % 100 === 0 ? String(pence / 100) : (pence / 100).toFixed(2));
const gbp = (pence) => `£${pounds(pence)}`;
function money(prompt, pence, explanation, slips = []) {
  const mistakes = slips.map(([p, cause]) => ({ answer: p / 100, cause }));
  const value = pence / 100;
  return { type: "short", mistakes, prompt: `${prompt} Give your answer in pounds.`, accept: [...new Set([pounds(pence), value.toFixed(2), String(value)])], explanation };
}

function wagesGenerator() {
  const hours = randomInt(12, 38), rate = choice([900, 1050, 1120, 1240, 1300]);
  return money(`Sam works ${hours} hours at ${gbp(rate)} an hour. How much does Sam earn?`, hours * rate, `${hours} × ${gbp(rate)} = ${gbp(hours * rate)}.`);
}
function overtimeGenerator() {
  const basic = randomInt(30, 37), extra = randomInt(2, 8), rate = choice([1000, 1200, 1400, 1600]);
  const total = basic * rate + extra * rate * 1.5;
  return money(`Ali is paid ${gbp(rate)} an hour for ${basic} hours, then time and a half for ${extra} hours of overtime. What is Ali's total pay?`, total, `Basic pay ${gbp(basic * rate)}. Overtime rate ${gbp(rate * 1.5)} × ${extra} = ${gbp(extra * rate * 1.5)}. Total ${gbp(total)}.`, [[(basic + extra) * rate, "Paid the overtime at the normal rate, not time and a half."], [basic * rate, "Left the overtime out."]]);
}
function incomeTaxGenerator() {
  const allowance = 12570, salary = randomInt(16, 45) * 1000, tax = (salary - allowance) * 20;
  return money(`Jo earns £${salary} a year. The first £${allowance} is tax free and the rest is taxed at 20%. How much tax does Jo pay in a year?`, tax, `Taxable pay is £${salary} − £${allowance} = £${salary - allowance}. 20% of that is ${gbp(tax)}.`, [[salary * 20, "Forgot to take off the tax-free amount first."], [salary * 100 - tax, "Gave pay after tax, not the tax."]]);
}
function vatGenerator() {
  const net = randomInt(4, 80) * 500, total = net * 1.2;
  return money(`A bill is ${gbp(net)} before VAT. VAT is charged at 20%. What is the total bill?`, total, `20% of ${gbp(net)} is ${gbp(net * 0.2)}, so the total is ${gbp(total)}.`, [[net * 0.2, "Gave just the VAT, not the total bill."], [net * 0.8, "Took the VAT off instead of adding it."]]);
}
function discountGenerator() {
  const price = randomInt(4, 60) * 500, off = choice([10, 15, 20, 25, 30]), sale = (price * (100 - off)) / 100;
  return money(`A coat costs ${gbp(price)}. In a sale there is ${off}% off. What is the sale price?`, sale, `${off}% of ${gbp(price)} is ${gbp(price - sale)}. Take that away to get ${gbp(sale)}.`, [[price - sale, "Gave the discount, not the sale price."]]);
}
function profitGenerator() {
  const cost = randomInt(2, 30) * 200, percent = choice([10, 20, 25, 50, 75]), sell = (cost * (100 + percent)) / 100;
  return { type: "short", prompt: `A stall buys a bag for ${gbp(cost)} and sells it for ${gbp(sell)}. What is the percentage profit?`, mistakes: [{ answer: Math.round(((sell - cost) / sell) * 100), cause: "Divided the profit by the selling price instead of the cost." }, { answer: (sell - cost) / 100, cause: "Gave the profit in pounds, not as a percentage." }], accept: [String(percent), `${percent}%`], explanation: `Profit is ${gbp(sell - cost)}. ${gbp(sell - cost)} ÷ ${gbp(cost)} × 100 = ${percent}%.` };
}
function bestBuyGenerator() {
  const unit = choice([25, 30, 35, 40]);
  const small = randomInt(3, 5), large = small * 2 + randomInt(0, 2), better = choice([true, false]);
  const smallPrice = small * unit, largePrice = large * (better ? unit - 5 : unit + 5);
  const options = [`The pack of ${large}`, `The pack of ${small}`, "They cost the same per can"];
  return { type: "mcq", prompt: `Cans are sold as ${small} for ${gbp(smallPrice)} or ${large} for ${gbp(largePrice)}. Which is better value?`, options, correctIndex: better ? 0 : 1, explanation: `Per can: ${smallPrice / small}p in the pack of ${small} and ${largePrice / large}p in the pack of ${large}. The lower price per can is better value.` };
}
function exchangeGenerator() {
  const rate = choice([110, 115, 120, 125]), amount = randomInt(2, 20) * 20, euros = (amount * rate) / 100;
  const back = choice([true, false]);
  if (back) return money(`The exchange rate is £1 = €${(rate / 100).toFixed(2)}. Change €${euros} back into pounds.`, amount * 100, `Divide euros by the rate: ${euros} ÷ ${(rate / 100).toFixed(2)} = £${amount}.`);
  return { type: "short", prompt: `The exchange rate is £1 = €${(rate / 100).toFixed(2)}. How many euros do you get for £${amount}?`, mistakes: [{ answer: Math.round((amount * 10000) / rate) / 100, cause: "Divided by the exchange rate instead of multiplying." }], accept: [String(euros), euros.toFixed(2), `€${euros}`], explanation: `Multiply pounds by the rate: ${amount} × ${(rate / 100).toFixed(2)} = €${euros}.` };
}
function simpleInterestGenerator() {
  const amount = randomInt(2, 40) * 100, rate = randomInt(2, 6), years = randomInt(2, 5), interest = amount * rate * years;
  return money(`£${amount} is saved at ${rate}% simple interest per year. How much interest is earned in ${years} years?`, interest, `One year earns ${gbp(amount * rate)}. × ${years} years = ${gbp(interest)}.`, [[amount * rate, "Worked out one year only."], [amount * 100 + interest, "Gave the total in the account, not just the interest."]]);
}
function compoundInterestGenerator() {
  const amount = randomInt(2, 30) * 500, rate = choice([2, 4, 5, 10]);
  const total = (amount * (100 + rate) * (100 + rate)) / 100;
  return money(`£${amount} is saved at ${rate}% compound interest per year. How much is in the account after 2 years?`, total, `After year 1: ${gbp(amount * (100 + rate))}. Add ${rate}% of that for year 2: ${gbp(total)}.`, [[amount * (100 + 2 * rate), "Used simple interest instead of compound."], [amount * (100 + rate), "Stopped after one year."]]);
}
function energyBillGenerator() {
  const days = choice([30, 31, 90]), standing = choice([40, 50, 60]), units = randomInt(10, 60) * 10, unit = choice([20, 25, 30]);
  const total = days * standing + units * unit;
  return money(`Electricity costs ${unit}p per unit plus a standing charge of ${standing}p a day. What is the bill for ${units} units over ${days} days?`, total, `Units: ${gbp(units * unit)}. Standing charge: ${gbp(days * standing)}. Total ${gbp(total)}.`, [[units * unit, "Left out the standing charge."], [units * unit + standing, "Added the standing charge once instead of every day."]]);
}
function loanGenerator() {
  const months = choice([12, 18, 24, 36]), monthly = randomInt(4, 20) * 1000, borrowed = Math.floor((months * monthly * 0.85) / 10000) * 10000;
  const extra = months * monthly - borrowed;
  return money(`A loan of ${gbp(borrowed)} is repaid at ${gbp(monthly)} a month for ${months} months. How much more than the loan is paid back?`, extra, `Total repaid is ${months} × ${gbp(monthly)} = ${gbp(months * monthly)}. Take away the ${gbp(borrowed)} borrowed: ${gbp(extra)}.`, [[months * monthly, "Gave the total repaid, not the extra."]]);
}
function budgetGenerator() {
  const income = randomInt(12, 24) * 10000, rent = randomInt(40, 70) * 1000, food = randomInt(15, 30) * 1000, bills = randomInt(8, 20) * 1000;
  const left = income - rent - food - bills;
  return money(`Each month Kit earns ${gbp(income)} and spends ${gbp(rent)} on rent, ${gbp(food)} on food and ${gbp(bills)} on bills. How much is left?`, left, `${gbp(income)} − ${gbp(rent)} − ${gbp(food)} − ${gbp(bills)} = ${gbp(left)}.`, [[income - rent - food, "Missed one of the costs."], [rent + food + bills, "Gave total spending, not what is left."]]);
}
function packsGenerator() {
  const size = choice([6, 8, 12]), price = choice([150, 240, 325]), packs = randomInt(3, 12), people = (packs - 1) * size + randomInt(1, size - 1);
  return money(`Cakes come in boxes of ${size} costing ${gbp(price)} each. What is the cost of buying one cake for each of ${people} people?`, packs * price, `${people} ÷ ${size} rounds up to ${packs} boxes. ${packs} × ${gbp(price)} = ${gbp(packs * price)}.`, [[(packs - 1) * price, "Rounded the number of boxes down instead of up."]]);
}

// Harder (CC) money questions: two or three steps each.
function commissionGenerator() {
  const rate = choice([110, 120, 125]), amount = randomInt(5, 30) * 20, fee = choice([2, 3, 5]);
  const changed = amount * (100 - fee), euros = changed * rate; // euros is in hundredths of a cent
  const answer = euros / 10000;
  return { type: "short", prompt: `A bureau takes ${fee}% commission, then changes what is left at £1 = €${(rate / 100).toFixed(2)}. How many euros do you get for £${amount}?`, accept: [...new Set([String(answer), answer.toFixed(2), `€${answer.toFixed(2)}`])], mistakes: [{ answer: (amount * rate) / 100, cause: "Forgot to take off the commission." }, { answer: changed / 100, cause: "Took off the commission but didn't change it into euros." }], explanation: `${fee}% of £${amount} is ${gbp(amount * fee)}, leaving ${gbp(changed)}. × ${(rate / 100).toFixed(2)} = €${answer.toFixed(2)}.` };
}
function depositGenerator() {
  const cash = randomInt(4, 16) * 10000, percent = choice([10, 20, 25]), months = choice([12, 18, 24]);
  const deposit = (cash * percent) / 100;
  const monthly = Math.ceil(((cash - deposit) * 1.15) / months / 100) * 100;
  const total = deposit + months * monthly, extra = total - cash;
  return money(`A sofa costs ${gbp(cash)} in cash. On credit you pay a ${percent}% deposit, then ${months} payments of ${gbp(monthly)}. How much more does it cost on credit?`, extra, `Deposit ${gbp(deposit)}. Payments ${months} × ${gbp(monthly)} = ${gbp(months * monthly)}. Total ${gbp(total)}, which is ${gbp(extra)} more than ${gbp(cash)}.`, [[total, "Gave the total credit price, not how much more it is."], [cash - months * monthly > 0 ? cash - months * monthly : months * monthly - cash, "Left the deposit out."]]);
}
function depreciationGenerator() {
  const value = randomInt(8, 40) * 50000, rate = choice([10, 15, 20]);
  const after = (value * (100 - rate) * (100 - rate)) / 10000;
  return money(`A van is worth ${gbp(value)}. It loses ${rate}% of its value each year. What is it worth after 2 years?`, after, `After year 1: ${gbp((value * (100 - rate)) / 100)}. Take ${rate}% off that for year 2: ${gbp(after)}.`, [[(value * (100 - 2 * rate)) / 100, "Took the same amount off both years instead of working from the new value."], [(value * (100 - rate)) / 100, "Stopped after one year."]]);
}
function takeHomeGenerator() {
  const salary = randomInt(27, 70) * 600, allowance = 12570; // pounds
  const tax = (salary - allowance) * 20, net = salary * 100 - tax; // pence
  const monthly = net / 12;
  return money(`Rhian earns £${salary} a year. The first £${allowance} is tax free and the rest is taxed at 20%. What is her pay each month after tax?`, monthly, `Tax: 20% of £${salary - allowance} = ${gbp(tax)}. Pay after tax ${gbp(net)}. ÷ 12 = ${gbp(monthly)}.`, [[net, "Gave the yearly pay, not the monthly pay."], [Math.round((salary * 80) / 12), "Forgot the tax-free amount."], [Math.round(tax / 12), "Gave the monthly tax, not the pay."]]);
}
function offersGenerator() {
  const price = randomInt(4, 20) * 100, off = choice([20, 25, 30]);
  const a = price * 2, b = (price * 3 * (100 - off)) / 100, dearer = Math.max(a, b), saving = Math.abs(a - b);
  return money(`You want 3 shirts that cost ${gbp(price)} each. Shop A has "3 for the price of 2". Shop B takes ${off}% off everything. How much do you save by using the cheaper shop?`, saving, `Shop A: 2 × ${gbp(price)} = ${gbp(a)}. Shop B: ${gbp(price * 3)} less ${off}% = ${gbp(b)}. Difference ${gbp(dearer)} − ${gbp(Math.min(a, b))} = ${gbp(saving)}.`, [[Math.min(a, b), "Gave the cheaper price, not the saving."], [price * 3 - Math.min(a, b), "Compared with full price instead of the other shop."]]);
}
function stallProfitGenerator() {
  const count = choice([20, 40, 50]), each = choice([50, 80, 100, 120]), percent = choice([20, 25, 50, 60]), unsold = choice([2, 4, 5]);
  const cost = count * each, sold = count - unsold;
  const sellEach = Math.round((cost * (100 + percent)) / 100 / sold / 5) * 5;
  const takings = sold * sellEach, profit = takings - cost;
  const answer = Math.round((profit / cost) * 100);
  return { type: "short", prompt: `A stall buys ${count} drinks for ${gbp(cost)}. It sells all but ${unsold} of them at ${gbp(sellEach)} each. What is the percentage profit? Round to the nearest whole number.`, accept: [String(answer), `${answer}%`], mistakes: [{ answer: Math.round(((count * sellEach - cost) / cost) * 100), cause: "Counted the unsold drinks as sold." }, { answer: Math.round((profit / takings) * 100), cause: "Divided the profit by the takings instead of the cost." }], explanation: `Takings: ${sold} × ${gbp(sellEach)} = ${gbp(takings)}. Profit ${gbp(profit)}. ${gbp(profit)} ÷ ${gbp(cost)} × 100 = ${answer}%.` };
}

export const MATHS_GENERATORS = [
  { id: "m1gen-percent", topicId: "maths-1", grade: "FF", hint: "Try finding 10% of the number first, then use that to build up to the percentage you need.", generate: percentOfGenerator },
  { id: "m1gen-round", topicId: "maths-1", grade: "GG", hint: "Look only at the digit just after the second decimal place to decide whether to round up.", generate: roundingGenerator },
  { id: "m1gen-standardform", topicId: "maths-1", grade: "FF", hint: "Multiplying by a power of 10 just shifts the decimal point that many places to the right.", generate: standardFormGenerator },
  { id: "m2gen-linear", topicId: "maths-2", grade: "EE", hint: "Get the x-term on its own first by dealing with the number that's added or subtracted, then divide.", generate: solveLinearGenerator },
  { id: "m2gen-nthterm", topicId: "maths-2", grade: "GG", hint: "Substitute the term number into the expression in place of n.", generate: nthTermGenerator },
  { id: "m2gen-expand", topicId: "maths-2", grade: "EE", hint: "Multiply out the bracket first, then combine it with the other term.", generate: expandSimplifyGenerator },
  { id: "m3gen-shareratio", topicId: "maths-3", grade: "EE", hint: "Work out what one share is worth first, then scale up to the share you need.", generate: shareRatioGenerator },
  { id: "m3gen-percentchange", topicId: "maths-3", grade: "FF", hint: "Work out the percentage of the original amount first, then add or subtract it.", generate: percentChangeGenerator },
  { id: "m3gen-speed", topicId: "maths-3", grade: "GG", hint: "Speed is distance divided by time.", generate: speedGenerator },
  { id: "m4gen-rectarea", topicId: "maths-4", grade: "GG", hint: "Multiply the two side lengths together.", generate: rectangleAreaGenerator },
  { id: "m4gen-cuboidvol", topicId: "maths-4", grade: "GG", hint: "Multiply all three dimensions together.", generate: cuboidVolumeGenerator },
  { id: "m4gen-pythagoras", topicId: "maths-4", grade: "EE", hint: "This is a right-angled triangle — think about the relationship between the squares of its three sides.", generate: pythagorasGenerator },
  { id: "m5gen-mean", topicId: "maths-5", grade: "GG", hint: "Add all the numbers together, then divide by how many there are.", generate: meanGenerator },
  { id: "m5gen-range", topicId: "maths-5", grade: "GG", hint: "Subtract the smallest number from the largest.", generate: rangeGenerator },
  { id: "m5gen-probability", topicId: "maths-5", grade: "FF", hint: "Count how many balls match what you want out of the total, then simplify that fraction.", generate: probabilityGenerator },
  { id: "m6gen-wages", topicId: "maths-6", grade: "GG", hint: "Multiply hours by the hourly rate.", generate: wagesGenerator },
  { id: "m6gen-overtime", topicId: "maths-6", grade: "DD", hint: "Work out the overtime rate first.", generate: overtimeGenerator },
  { id: "m6gen-incometax", topicId: "maths-6", grade: "DD", hint: "Take off the tax-free amount before finding 20%.", generate: incomeTaxGenerator },
  { id: "m6gen-vat", topicId: "maths-6", grade: "FF", hint: "Find 10% and double it.", generate: vatGenerator },
  { id: "m6gen-discount", topicId: "maths-6", grade: "FF", hint: "Work out the discount, then subtract it.", generate: discountGenerator },
  { id: "m6gen-profit", topicId: "maths-6", grade: "DD", hint: "Divide the profit by what was paid, not the selling price.", generate: profitGenerator },
  { id: "m6gen-bestbuy", topicId: "maths-6", grade: "EE", hint: "Find the price of one can in each pack.", generate: bestBuyGenerator },
  { id: "m6gen-exchange", topicId: "maths-6", grade: "EE", hint: "Pounds to euros multiplies; euros to pounds divides.", generate: exchangeGenerator },
  { id: "m6gen-simpleinterest", topicId: "maths-6", grade: "EE", hint: "Find one year's interest first.", generate: simpleInterestGenerator },
  { id: "m6gen-compoundinterest", topicId: "maths-6", grade: "CC", hint: "Year 2 interest is worked out on the new total.", generate: compoundInterestGenerator },
  { id: "m6gen-energybill", topicId: "maths-6", grade: "DD", hint: "Change pence into pounds at the end.", generate: energyBillGenerator },
  { id: "m6gen-loan", topicId: "maths-6", grade: "EE", hint: "Find the total of all the payments first.", generate: loanGenerator },
  { id: "m6gen-budget", topicId: "maths-6", grade: "GG", hint: "Subtract each cost from the income.", generate: budgetGenerator },
  { id: "m6gen-packs", topicId: "maths-6", grade: "EE", hint: "You can't buy part of a box, so round up.", generate: packsGenerator },
  { id: "m6gen-commission", topicId: "maths-6", grade: "CC", hint: "Take the commission off first, then change the money.", generate: commissionGenerator },
  { id: "m6gen-deposit", topicId: "maths-6", grade: "CC", hint: "Find the total paid on credit, including the deposit.", generate: depositGenerator },
  { id: "m6gen-depreciation", topicId: "maths-6", grade: "CC", hint: "Year 2 is worked out on the new, lower value.", generate: depreciationGenerator },
  { id: "m6gen-takehome", topicId: "maths-6", grade: "CC", hint: "Find the tax, take it off, then divide by 12.", generate: takeHomeGenerator },
  { id: "m6gen-offers", topicId: "maths-6", grade: "CC", hint: "Work out the price of 3 shirts in each shop.", generate: offersGenerator },
  { id: "m6gen-stallprofit", topicId: "maths-6", grade: "CC", hint: "Only count the drinks that were sold.", generate: stallProfitGenerator }
];

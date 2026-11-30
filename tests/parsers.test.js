// Run with: node tests/parsers.test.js
const assert = require('assert');
const P = require('../app/parsers.js');

const eq = (actual, expected, label) => {
  assert.strictEqual(actual, expected, `${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
};
let n = 0;
const t = (label, actual, expected) => { eq(actual, expected, label); n++; };

// amounts
t('digits', P.parseAmount('5000'), 5000);
t('commas', P.parseAmount('1,500'), 1500);
t('devanagari digits', P.parseAmount('५०००'), 5000);
t('hindi words', P.parseAmount('पाँच हजार'), 5000);
t('hindi nukta', P.parseAmount('दो हज़ार'), 2000);
t('hindi lakh', P.parseAmount('दो लाख'), 200000);
t('hindi sau', P.parseAmount('एक सौ पचास'), 150);
t('marathi shey', P.parseAmount('पाचशे'), 500);
t('english words', P.parseAmount('two thousand five hundred'), 2500);
t('number + multiplier', P.parseAmount('5 हज़ार'), 5000);
t('sentence', P.parseAmount('I want 3000 rupees'), 3000);
t('garbage', P.parseAmount('hello there'), null);
t('dedh sau', P.parseAmount('डेढ़ सौ'), 150);
t('dhai hazaar', P.parseAmount('ढाई हज़ार'), 2500);
t('romanised hindi needs the LLM', P.parseAmount('ek hazaar rupaye'), null);

// mobile
t('mobile plain', P.parseMobile('9876543210'), '9876543210');
t('mobile spaced', P.parseMobile('98765 43210'), '9876543210');
t('mobile words', P.parseMobile('nine eight seven six five four three two one zero'), '9876543210');
t('mobile +91', P.parseMobile('+91 98765 43210'), '9876543210');
t('mobile short', P.parseMobile('12345'), null);
t('mobile bad start', P.parseMobile('5876543210'), null);
t('mobile double', P.parseMobile('98 double 7 6 5 4 3 2 1'), '9877654321');

// account
t('account ok', P.parseAccount('12345678901'), '12345678901');
t('account short', P.parseAccount('123'), null);

// names
t('hindi name', P.parseName('मेरा नाम रमेश कुमार है'), 'रमेश कुमार');
t('latin name', P.parseName('ramesh kumar ji'), 'Ramesh Kumar');
t('honorific', P.parseName('Shri Suresh Patil'), 'Suresh Patil');
t('empty name', P.parseName('जी'), null);

// date of birth
t('dob english', P.parseDob('15 March 1950'), '15/03/1950');
t('dob slash', P.parseDob('15/03/1950'), '15/03/1950');
t('dob dash', P.parseDob('15-3-1950'), '15/03/1950');
t('dob devanagari', P.parseDob('१५ मार्च १९५०'), '15/03/1950');
t('dob hindi month', P.parseDob('1 जनवरी 1960'), '01/01/1960');
t('dob 2-digit year', P.parseDob('15 मार्च 50'), '15/03/1950');
t('dob invalid day', P.parseDob('31/02/1950'), null);
t('dob garbage', P.parseDob('my birthday'), null);
t('dob future', P.parseDob('1/1/2999'), null);

// yes / no
t('yes hindi', P.yesNo('हाँ जी'), 'yes');
t('yes marathi', P.yesNo('होय'), 'yes');
t('yes latin', P.yesNo('haan'), 'yes');
t('no hindi', P.yesNo('नहीं'), 'no');
t('no beats yes', P.yesNo('सही नहीं है'), 'no');
t('no latin', P.yesNo('nahi'), 'no');
t('unclear', P.yesNo('maybe'), null);

// commands
t('cmd back', P.command('पीछे'), 'back');
t('cmd help', P.command('help me please'), 'help');
t('cmd repeat', P.command('फिर से'), 'repeat');
t('long sentence is not a command', P.command('मेरा नाम रमेश कुमार है पीछे वाले गाँव'), null);

// "I don't have it / skip"
t('skip hindi no account', P.wantsSkip('मेरे पास खाता नहीं है'), true);
t('skip hindi dont know', P.wantsSkip('पता नहीं'), true);
t('skip bare no', P.wantsSkip('नहीं'), true);
t('skip marathi', P.wantsSkip('माहित नाही'), true);
t('skip english', P.wantsSkip('I do not have an account'), true);
t('skip english dont know', P.wantsSkip("don't know"), true);
t('skip word', P.wantsSkip('skip'), true);
t('real number is not skip', P.wantsSkip('12345678901'), false);
t('real name is not skip', P.wantsSkip('रमेश कुमार'), false);
t('yes is not skip', P.wantsSkip('हाँ'), false);

console.log(`All ${n} parser checks passed.`);

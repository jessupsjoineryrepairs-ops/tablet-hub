'use strict';
// "For some reason, Nova just woke up and said like some Spanish or something." (1 January 2027)
// Google works out by itself which language it hears, and a noise, a song or the TV can sound like any of them. Then it answers in that one. This family speaks English, with Māori in it.
const set = (s) => new Set(s.split(/\s+/));
// Words people only say in another language (Spanish, Portuguese, French, Italian, German, Dutch, Indonesian, Filipino, Hindi in our letters). None that are English or Māori too.
const OTHER = set('hola gracias puedo puedes puede ayudar ayudarte ayudarle qué que cómo como está estás están estoy soy eres hoy aquí ahora bueno buenos buenas días tardes noches muy pero más también algo siento entendí entiendo claro por para una unos unas el los las del lo es y su tus con sobre quieres quiere necesitas hacer favor señor bien todo nada hasta luego adiós perdón dime eso esto esta este sí mañana ayer tiempo lluvia luz luces casa temperatura grados uno dos tres cuatro cinco seis siete ocho nueve diez veinte treinta son las ' +
  'você vocês não olá obrigado obrigada posso ajudar uma em tudo bem hoje isso seu sua estou são muito mais fazer graus je vous nous est sont les des une pour avec bonjour bonsoir salut suis pas et ce cette dans oui merci comment puis peux aider aujourd\'hui c\'est très qui quoi sur ne degrés il elle heures désolé ' +
  'ciao sono che posso aiutarti oggi grazie non è il per sto bene cosa questo sei buongiorno prego gradi ore ich und der das ist nicht wie kann dir ihnen helfen heute hallo ein eine guten mir auf mit für sie es du bist bin danke bitte gerne wir uhr grad ik het een je hoe vandaag goed niet dank met voor ben ' +
  'saya apa yang anda bisa ada hari ini tidak untuk dengan selamat terima kasih halo kamu ako ikaw ang mga kumusta salamat po kya hai aap namaste mein kaise nahi');
const ALSO = set('la le de en un no me te mi se si tu a o e al di da do os as den dem den von zu im am so van'); // these count only beside one of the others
const HELLO = set('hola gracias claro bonjour bonsoir merci ciao grazie hallo danke bitte olá obrigado obrigada buenos buenas adiós oui salut selamat namaste kumusta perdón');
const ENGLISH = set('a an the is are was were be been am i\'m it\'s that\'s there\'s you\'re it i you your we they he she him her my of to in and or but for on at with that this these what when where who why how which can could will would should do does did don\'t have has had not yes yeah okay ok sure got here there now today tonight tomorrow all off done turn turned turning set playing right just well so if from about up down out over degrees minutes hours sorry good morning evening night hello hi hey thanks let me see look lights light more some one two three no by as');
const words = (t) => String(t || '').toLowerCase().replace(/\u2019/g, '\'').match(/[\p{L}\p{M}']+/gu) || [];

// Is this another language? Only when it is plain: a name or a title in the middle of English ("El Niño is coming", "La Bamba") is not.
function foreign(text) {
  const w = words(text), n = w.length; if (!n) return false;
  if (w.filter((x) => /[^\p{Script=Latin}\p{M}']/u.test(x)).length > n * 0.3) return true; // in other letters
  const en = w.filter((x) => ENGLISH.has(x)).length, own = w.filter((x) => OTHER.has(x) || /[áéíóúñçãõêèàùœßäöüğşıîôûëï]/.test(x)).length, all = own && own + w.filter((x) => !OTHER.has(x) && ALSO.has(x)).length;
  if (n < 4) return (/[¿¡]/.test(text) && own > 0) || (w.some((x) => HELLO.has(x)) && !w.some((x) => ENGLISH.has(x) && !ALSO.has(x))) || (own >= 3 && !en);
  return own >= 2 && all >= 3 && all > en * 1.5 && all >= n * 0.3;
}
// Is it clear by now that it is English? (The first words of an answer may say nothing yet.)
const english = (text) => { const w = words(text); return w.length > 3 || w.some((x) => ENGLISH.has(x) && !ALSO.has(x)); };
// "How do you say good morning in Spanish?": then she may.
const wanted = (text) => /\b(?:spanish|french|german|italian|m[aā]ori|te reo|japanese|chinese|mandarin|cantonese|korean|hindi|punjabi|dutch|portuguese|samoan|tongan|fijian|filipino|tagalog|russian|arabic|latin|greek|swedish|danish|norwegian|indonesian|thai|vietnamese|polish|turkish|languages?|translat\w+|foreign|lyrics)\b/i.test(String(text || ''));
module.exports = { foreign, english, wanted };

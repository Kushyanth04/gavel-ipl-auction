// Batting hand and bowling style per player, for the one-line description.
// Format: 'HAND|STYLE'. HAND: L or R, or empty when not sure. STYLE (empty when not sure or not a bowler):
//   RF right-arm fast, RFM right-arm fast-medium, RM right-arm medium,
//   LF left-arm fast, LFM left-arm fast-medium, LM left-arm medium,
//   OB off-spin, LB leg-spin, SLA left-arm orthodox spin, LWS left-arm wrist spin.
// Players not listed (mostly uncapped domestic players) fall back to the role and the pace/spin tag.
// Only add a value you are sure of: a wrong hand is worse than none.

const STYLES = {
  // CSK
  'Akeal Hosein': 'L|SLA', 'Anshul Kamboj': 'R|RFM', 'Ayush Mhatre': 'R|OB', 'Dewald Brevis': 'R|LB',
  'Gurjapneet Singh': '|LFM', 'Jack Edwards': 'R|RFM', 'Jamie Overton': 'R|RF', 'Mukesh Choudhary': 'L|LFM',
  'Noor Ahmad': '|LWS', 'Rahul Chahar': 'R|LB', 'Ruturaj Gaikwad': 'R|', 'Sanju Samson': 'R|',
  'Sarfaraz Khan': 'R|', 'Shivam Dube': 'L|RM', 'Shreyas Gopal': 'R|LB', 'Urvil Patel': 'R|',
  // DC
  'Ashutosh Sharma': 'R|', 'Auqib Nabi': 'R|RM', 'Axar Patel': 'L|SLA', 'David Miller': 'L|', 'KL Rahul': 'R|',
  'Kyle Jamieson': 'R|RF', 'Lungi Ngidi': 'R|RF', 'Mukesh Kumar': 'R|RFM', 'Prithvi Shaw': 'R|',
  'Rishabh Pant': 'L|', 'Sameer Rizvi': 'R|OB', 'Tristan Stubbs': 'R|OB', 'Vipraj Nigam': 'R|LB',
  'Zeeshan Ansari': 'R|LB',
  // GT
  'Anuj Rawat': 'L|', 'Glenn Phillips': 'R|OB', 'Gurnoor Brar': 'R|RFM', 'Harshal Patel': 'R|RM',
  'Jason Holder': 'R|RFM', 'Jayant Yadav': 'R|OB', 'Jos Buttler': 'R|', 'Kagiso Rabada': 'L|RF',
  'Kumar Kushagra': 'R|', 'Manav Suthar': 'L|SLA', 'Mohammed Siraj': 'R|RFM', 'Arshad Khan': 'L|LFM',
  'Nishant Sindhu': 'L|SLA', 'Prasidh Krishna': 'R|RFM', 'Sai Kishore': 'L|SLA', 'Rahul Tewatia': 'L|LB',
  'Rashid Khan': 'R|LB', 'Sai Sudharsan': 'L|', 'Shubman Gill': 'R|', 'Tom Banton': 'R|',
  'Washington Sundar': 'L|OB',
  // KKR
  'Angkrish Raghuvanshi': 'R|', 'Anukul Roy': 'L|SLA', 'Cameron Green': 'R|RFM', 'Finn Allen': 'R|',
  'Harshit Rana': 'R|RFM', 'Kartik Tyagi': 'R|RF', 'Manish Pandey': 'R|', 'Prashant Solanki': 'R|LB',
  'Ramandeep Singh': 'R|RM', 'Rinku Singh': 'L|', 'Rovman Powell': 'R|RM', 'Sunil Narine': 'L|OB',
  'Tim Seifert': 'R|', 'Vaibhav Arora': 'R|RFM', 'Varun Chakaravarthy': 'R|LB',
  // LSG
  'Abdul Samad': 'R|LB', 'Aiden Markram': 'R|OB', 'Akash Singh': 'R|LFM', 'Arjun Tendulkar': 'L|LFM',
  'Arshin Kulkarni': 'R|RM', 'Ayush Badoni': 'R|OB', 'Digvesh Rathi': 'R|LB', 'Josh Inglis': 'R|',
  'Kuldeep Yadav': 'L|LWS', 'Mayank Yadav': 'R|RF', 'Mohsin Khan': 'L|LFM', 'Nicholas Pooran': 'L|',
  'Prince Yadav': 'R|RFM', 'Sam Curran': 'L|LFM', 'Shahbaz Ahmed': 'L|SLA',
  // MI
  'Arshdeep Singh': 'L|LFM', 'Ashwani Kumar': '|LFM', 'Corbin Bosch': 'R|RFM', 'Jasprit Bumrah': 'R|RF',
  'Mitchell Santner': 'L|SLA', 'Naman Dhir': 'R|OB', 'Quinton de Kock': 'L|', 'Raghu Sharma': 'R|LB',
  'Raj Bawa': 'L|RFM', 'Rohit Sharma': 'R|', 'Ryan Rickelton': 'L|', 'Shardul Thakur': 'R|RFM',
  'Sherfane Rutherford': 'L|RFM', 'Suryakumar Yadav': 'R|', 'Tilak Varma': 'L|OB', 'Will Jacks': 'R|OB',
  // PBKS
  'Azmatullah Omarzai': 'R|RFM', 'Ben Dwarshuis': 'L|LFM', 'Cooper Connolly': 'L|SLA', 'Hardik Pandya': 'R|RFM',
  'Harpreet Brar': 'L|SLA', 'Marcus Stoinis': 'R|RM', 'Musheer Khan': 'R|SLA', 'Prabhsimran Singh': 'R|',
  'Priyansh Arya': 'L|', 'Shashank Singh': 'R|', 'Shreyas Iyer': 'R|LB', 'Suryansh Shedge': 'R|RM',
  'Vishnu Vinod': 'R|', 'Vijaykumar Vyshak': 'R|RFM', 'Xavier Bartlett': 'R|RFM', 'Yash Thakur': 'R|RFM',
  'Yuzvendra Chahal': 'R|LB',
  // RR
  'Dasun Shanaka': 'R|RM', 'Dhruv Jurel': 'R|', 'Donovan Ferreira': 'R|OB', 'Jofra Archer': 'R|RF',
  'Lhuan-dre Pretorius': 'L|', 'Manimaran Siddharth': 'R|SLA', 'Mohammed Shami': 'R|RFM', 'Nandre Burger': 'L|LFM',
  'Ravi Bishnoi': 'R|LB', 'Ravindra Jadeja': 'L|SLA', 'Riyan Parag': 'R|LB', 'Sandeep Sharma': 'R|RM',
  'Shubham Dubey': 'L|', 'Vaibhav Sooryavanshi': 'L|', 'Yashasvi Jaiswal': 'L|LB',
  // RCB
  'Bhuvneshwar Kumar': 'R|RM', 'Devdutt Padikkal': 'L|', 'Jacob Duffy': 'R|RFM', 'Jitesh Sharma': 'R|',
  'Jordan Cox': 'R|', 'Josh Hazlewood': 'L|RFM', 'Krunal Pandya': 'L|SLA', 'Nuwan Thushara': 'R|RFM',
  'Phil Salt': 'R|', 'Rajat Patidar': 'R|', 'Rasikh Salam Dar': 'R|RFM', 'Romario Shepherd': 'R|RFM',
  'Suyash Sharma': 'R|LB', 'Tim David': 'R|OB', 'Venkatesh Iyer': 'L|RM', 'Vicky Ostwal': '|SLA',
  'Virat Kohli': 'R|', 'Yash Dayal': 'L|LFM',
  // SRH
  'Abhishek Sharma': 'L|SLA', 'Aniket Verma': 'R|', 'Brydon Carse': 'R|RF', 'Eshan Malinga': 'R|RFM',
  'Harsh Dubey': 'L|SLA', 'Heinrich Klaasen': 'R|', 'Ishan Kishan': 'L|', 'Khaleel Ahmed': 'R|LFM',
  'Nathan Ellis': 'R|RFM', 'Nitish Kumar Reddy': 'R|RM', 'Pat Cummins': 'R|RF', 'Sakib Hussain': 'R|RFM',
  'R Smaran': 'L|', 'T Natarajan': 'L|LFM',
  // Auction pool: overseas and capped
  'Bevon Jacobs': 'R|', 'Karun Nair': 'R|', 'Pathum Nissanka': 'R|', 'Shimron Hetmyer': 'L|',
  'Ben Stokes': 'L|RFM', 'Deepak Hooda': 'R|OB', 'Duan Jansen': 'R|LF', 'Nathan Smith': 'R|RFM',
  'Rachin Ravindra': 'L|SLA', 'Shamar Springer': 'R|RFM', 'Wanindu Hasaranga': 'R|LB',
  'Connor Esterhuizen': 'R|', 'Rahul Tripathi': 'R|', 'Shai Hope': 'R|', 'Akash Deep': 'R|RFM',
  'Anrich Nortje': 'R|RF', 'Avesh Khan': 'R|RFM', 'Deepak Chahar': 'R|RM', 'Jaydev Unadkat': 'R|LFM',
  'Matheesha Pathirana': 'R|RF', 'Trent Boult': 'R|LFM', 'Tushar Deshpande': 'L|RFM',
  'Allah Mohammad Ghazanfar': 'R|OB', 'Maheesh Theekshana': 'R|OB', 'Mujeeb Ur Rahman': 'R|OB',
  'Dan Lawrence': 'R|OB', 'Keemo Paul': 'R|RFM', 'Nikhil Chaudhary': 'R|LB', 'Tom Curran': 'R|RFM',
  'Wiaan Mulder': 'R|RFM', 'Will Sutherland': 'R|RFM', 'Kuldeep Sen': 'R|RF', 'Mahli Beardman': 'R|RF',
  'Riley Meredith': 'R|RF', 'Shamar Joseph': '|RF', 'Shivam Mavi': 'R|RFM', 'Sonny Baker': 'R|RF',
  'Spencer Johnson': 'L|LF', 'Umran Malik': 'R|RF', 'Daniel Sams': 'R|LFM', 'Matthew Forde': 'R|RFM',
  'Mohammad Nabi': 'R|OB', 'Roston Chase': 'R|OB', 'Adam Milne': 'R|RF', 'Blessing Muzarabani': 'R|RFM',
  'Dilshan Madushanka': 'R|LFM', 'Fazalhaq Farooqi': 'L|LFM', 'Gerald Coetzee': 'R|RF',
  'Ottneil Baartman': 'R|RFM', 'Umesh Yadav': 'R|RF', "Will O'Rourke": 'R|RF', 'Chris Green': 'R|OB',
  'Dunith Wellalage': 'L|SLA', 'Eathan Bosch': 'R|RFM', 'Zak Foulkes': 'R|RFM', 'Billy Stanlake': 'L|RF',
  'Dushmantha Chameera': 'R|RF', 'Kwena Maphaka': 'L|LF', 'Lizaad Williams': 'L|RFM', 'Matthew Fisher': 'R|RFM',
  'Blair Tickner': 'R|RFM', 'Jayden Seales': 'L|RF', 'Matthew Potts': 'R|RFM', 'Reece Topley': 'R|LFM',
  'Richard Gleeson': 'R|RFM', 'Ishant Sharma': 'R|RF', 'Chetan Sakariya': 'L|LFM', 'Simarjeet Singh': 'R|RFM',
  'Gideon Peters': 'R|RF', 'JJ Basson': 'R|RFM',
  // Auction pool: Indian, mostly uncapped
  'Himmat Singh': 'R|', 'Mahipal Lomror': 'L|SLA', 'Nitish Rana': 'L|OB', 'Shahrukh Khan': 'R|OB',
  'Uday Saharan': 'R|', 'Nehal Wadhera': 'L|LB', 'Abishek Porel': 'L|', 'Robin Minz': 'L|',
  'Aryan Juyal': 'R|', 'Tejasvi Dahiya': 'R|', 'Mohammed Azharuddeen': 'R|', 'Andries Gous': 'R|',
  'Kunal Singh Rathore': 'L|', 'Raj Limbani': 'R|RFM', 'Naman Tiwari': 'L|LFM', 'Mayank Markande': 'R|LB',
  'Vignesh Puthur': 'R|LWS', 'Atharva Taide': 'L|SLA', 'Ajay Mandal': 'L|SLA', 'Anmolpreet Singh': 'R|',
  'Manan Vohra': 'R|', 'Paul Walter': 'L|LFM', 'Yudhvir Singh': 'R|RFM', 'Sanvir Singh': 'R|RFM',
  'Aaryavir Sehwag': 'R|', 'Ashwin Hebbar': 'R|', 'Mohit Rathee': 'R|LB', 'Rohan Kunnummal': 'R|',
  'Salman Nizar': 'L|', 'Atharva Ankolekar': 'L|SLA', 'Swapnil Singh': 'R|SLA', 'Tanush Kotian': 'R|OB',
  'Hrithik Shokeen': 'R|OB', 'Aman Khan': 'R|RFM', 'Atit Sheth': 'R|RFM', 'Shubhang Hegde': 'L|SLA',
  'Vidwath Kaverappa': 'R|RFM', 'Kumar Kartikeya': '|SLA',
};

const STYLE_NAMES = {
  RF: 'right-arm fast', RFM: 'right-arm fast-medium', RM: 'right-arm medium',
  LF: 'left-arm fast', LFM: 'left-arm fast-medium', LM: 'left-arm medium',
  OB: 'off-spin', LB: 'leg-spin', SLA: 'left-arm orthodox spin', LWS: 'left-arm wrist spin',
};
const SLOT = { top: 'top-order', mid: 'middle-order', fin: 'finisher', tail: 'lower-order' };

// Detailed line for the AI judge only (batting slot helps it rate an XI),
// e.g. "Left-hand top-order batter, bowls part-time off-spin"
function describeDetailed(p) {
  const [hand = '', style = ''] = (STYLES[p.name] || '|').split('|');
  const handTxt = hand === 'L' ? 'left-hand' : hand === 'R' ? 'right-hand' : '';
  const bowlTxt = STYLE_NAMES[style] || (p.bowlType === 'P' ? 'pace' : p.bowlType === 'S' ? 'spin' : '');
  const slot = SLOT[p.batPos] || '';
  if (p.role === 'BOWL') {
    const extra = p.bat >= 40 ? ', useful with the bat' : '';
    return cap(`${bowlTxt ? bowlTxt + ' ' : ''}bowler${extra}`);
  }
  if (p.role === 'AR') {
    const parts = [arKind(p)];
    const batAs = { top: 'top-order bat', mid: 'middle-order bat', fin: 'finisher', tail: 'lower-order bat' }[p.batPos] || 'bat';
    parts.push(`${handTxt ? handTxt + ' ' : ''}${batAs}`);
    if (bowlTxt) parts.push(STYLE_NAMES[style] ? bowlTxt : `bowls ${bowlTxt}`);
    return cap(parts.join(', '));
  }
  const who = p.role === 'WK' ? 'wicketkeeper-batter' : slot === 'finisher' ? 'finisher' : `${slot ? slot + ' ' : ''}batter`;
  const lead = p.role === 'WK' && slot && slot !== 'lower-order' ? `${handTxt ? handTxt + ' ' : ''}${slot === 'finisher' ? 'finishing' : slot} ${who}` : `${handTxt ? handTxt + ' ' : ''}${who}`;
  const part = p.bowl >= 40 && bowlTxt ? `, bowls part-time ${bowlTxt}` : '';
  return cap(lead + part);
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const arKind = (p) => (p.bat >= p.bowl + 8 ? 'batting all-rounder' : p.bowl >= p.bat + 8 ? 'bowling all-rounder' : 'all-rounder');

// The short line players see under the name.
//   Batter / keeper: batting hand only    "Right-hand batter", "Left-hand wicketkeeper-batter"
//   All-rounder: type, hand, bowling      "Batting all-rounder, right-hand bat, left-arm orthodox spin"
//   Bowler: bowling style only            "Right-arm fast bowler", "Leg-spin bowler"
function describe(p) {
  const [hand = '', style = ''] = (STYLES[p.name] || '|').split('|');
  const handTxt = hand === 'L' ? 'left-hand' : hand === 'R' ? 'right-hand' : '';
  const bowlTxt = STYLE_NAMES[style] || (p.bowlType === 'P' ? 'pace' : p.bowlType === 'S' ? 'spin' : '');
  if (p.role === 'BOWL') return cap(`${bowlTxt ? bowlTxt + ' ' : ''}bowler`);
  if (p.role === 'AR') {
    const parts = [arKind(p)];
    if (handTxt) parts.push(`${handTxt} bat`);
    if (bowlTxt) parts.push(STYLE_NAMES[style] ? bowlTxt : `bowls ${bowlTxt}`);
    return cap(parts.join(', '));
  }
  const who = p.role === 'WK' ? 'wicketkeeper-batter' : 'batter';
  return cap(`${handTxt ? handTxt + ' ' : ''}${who}`);
}

module.exports = { STYLES, describe, describeDetailed };

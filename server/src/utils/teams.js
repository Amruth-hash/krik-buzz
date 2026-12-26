/**
 * The league's team pool. Everything here is fictional (no real franchises or players).
 * Player names are generated deterministically and are unique across the whole league,
 * so "Ask the match" can refer to a player by name without ambiguity.
 * Batting order = array order; indexes 6..10 are the bowlers (see simulator/ballGenerator.js).
 */
const FIRST = ['Aarav', 'Arjun', 'Rohan', 'Vikram', 'Karan', 'Sameer', 'Aditya', 'Rahul', 'Nikhil', 'Pranav', 'Siddharth', 'Harsh', 'Ishaan', 'Kabir', 'Aman', 'Yash', 'Dev', 'Tarun', 'Manav', 'Rishi', 'Varun', 'Kunal', 'Jatin', 'Neel', 'Om', 'Parth', 'Rudra', 'Tanmay', 'Uday', 'Vivaan', 'Zaid', 'Ankit', 'Bhavesh', 'Chirag', 'Deepak', 'Eshan', 'Farhan', 'Gaurav', 'Hemant', 'Imran'];
const LAST = ['Desai', 'Mehta', 'Joshi', 'Rao', 'Khan', 'Nair', 'Verma', 'Shah', 'Iyer', 'Menon', 'Patel', 'Malhotra', 'Singh', 'Gupta', 'Kapoor', 'Chopra', 'Bhatia', 'Sethi', 'Arora', 'Bansal', 'Saxena', 'Yadav', 'Reddy', 'Naidu', 'Pillai', 'Kulkarni', 'Bose', 'Sen', 'Das', 'Ghosh', 'Thakur', 'Chauhan', 'Rathore', 'Shekhawat', 'Mishra', 'Pandey', 'Tripathi', 'Dubey', 'Agarwal', 'Jain'];

const TEAMS = [
  ['MUM', 'Mumbai Mavericks', 'Mumbai', 'Marine Drive Oval'],
  ['DEL', 'Delhi Dynamos', 'Delhi', 'Yamuna Park Stadium'],
  ['CHE', 'Chennai Chargers', 'Chennai', 'Marina Beach Ground'],
  ['KOL', 'Kolkata Comets', 'Kolkata', 'Hooghly Riverside Park'],
  ['BLR', 'Bengaluru Blazers', 'Bengaluru', 'Garden City Arena'],
  ['HYD', 'Hyderabad Hawks', 'Hyderabad', 'Charminar Cricket Ground'],
  ['JAI', 'Jaipur Jaguars', 'Jaipur', 'Pink City Stadium'],
  ['LKO', 'Lucknow Lions', 'Lucknow', 'Gomti Nagar Ground'],
];

export const TEAM_POOL = TEAMS.map(([key, name, city, ground], t) => ({
  key,
  name,
  short: key,
  city,
  venue: `${ground}, ${city}`,
  players: Array.from({ length: 11 }, (_, p) => {
    const n = t * 11 + p;
    return `${FIRST[n % FIRST.length]} ${LAST[(n * 7 + Math.floor(n / FIRST.length) * 3 + 1) % LAST.length]}`;
  }),
}));

export const teamByKey = (key) => TEAM_POOL.find((t) => t.key === String(key).toUpperCase()) || null;

// Single source of truth for the colleges, programs and program abbreviations shown in
// My Profile / Edit Profile. To add or rename a program, edit ONLY this file.
//
// NOTE: These are the initial options supplied for the project. Verify the names and
// abbreviations against CSPC's latest academic offerings before deployment.

const COLLEGES = [
  {
    code: 'CHS', name: 'College of Health Sciences',
    programs: [
      { name: 'BS Nursing', abbr: 'BSN' },
      { name: 'BS Midwifery', abbr: 'BSM' }
    ]
  },
  {
    code: 'CCS', name: 'College of Computer Studies',
    programs: [
      { name: 'BS Information Technology', abbr: 'BSIT' },
      { name: 'BS Computer Science', abbr: 'BSCS' },
      { name: 'BS Information Systems', abbr: 'BSIS' },
      { name: 'BS Library and Information Science', abbr: 'BSLIS' }
    ]
  },
  {
    code: 'CTHBM', name: 'College of Tourism, Hospitality and Business Management',
    programs: [
      { name: 'BS Office Administration', abbr: 'BSOA' },
      { name: 'BS Hospitality Management', abbr: 'BSHM' },
      { name: 'BS Entrepreneurship', abbr: 'BS Entrep' },
      { name: 'BS Tourism Management', abbr: 'BSTM' },
      { name: 'BS Business Administration \u2013 Major in Financial Management', abbr: 'BSBA-FM' }
    ]
  },
  {
    code: 'CEA', name: 'College of Engineering and Architecture',
    programs: [
      { name: 'BS Civil Engineering', abbr: 'BSCE' },
      { name: 'BS Electrical Engineering', abbr: 'BSEE' },
      { name: 'BS Electronics Engineering', abbr: 'BSECE' },
      { name: 'BS Mechanical Engineering', abbr: 'BSME' },
      { name: 'BS Architecture', abbr: 'BS Arch' },
      { name: 'BS Computer Engineering', abbr: 'BSCpE' }
    ]
  },
  {
    code: 'CAS', name: 'College of Arts and Sciences',
    programs: [
      { name: 'Bachelor in Human Services', abbr: 'BHS' },
      { name: 'BA English Language Studies', abbr: 'BAELS' },
      { name: 'BS Development Communication', abbr: 'BSDC' },
      { name: 'Bachelor of Public Administration', abbr: 'BPA' },
      { name: 'BS Mathematics', abbr: 'BSMath' },
      { name: 'BS Applied Mathematics', abbr: 'BSAM' }
    ]
  },
  {
    code: 'CTDE', name: 'College of Technological and Developmental Education',
    programs: [
      { name: 'Bachelor of Special Needs Education', abbr: 'BSNEd' },
      { name: 'Bachelor of Culture and Arts Education', abbr: 'BCAEd' },
      { name: 'Bachelor of Physical Education', abbr: 'BPEd' },
      { name: 'Bachelor of Technical-Vocational Teacher Education \u2013 Major in Food Service Management', abbr: 'BTVTEd-FSM' },
      { name: 'Bachelor of Technical-Vocational Teacher Education \u2013 Major in Electronics Technology', abbr: 'BTVTEd-ET' },
      { name: 'Bachelor of Technical-Vocational Teacher Education \u2013 Major in Fish Processing', abbr: 'BTVTEd-FP' }
    ]
  }
];

const YEAR_LEVELS = ['1st Year', '2nd Year', '3rd Year', '4th Year', '5th Year'];

// "College of Computer Studies (CCS)" is the label shown to students; the full name without the code is what is stored.
const label = (c) => c.name + ' (' + c.code + ')';

const collegeByName = (name) => COLLEGES.find((c) => c.name === name) || null;
const programByName = (name) => {
  for (const c of COLLEGES) {
    const p = c.programs.find((x) => x.name === name);
    if (p) return { college: c, program: p };
  }
  return null;
};

// True only when `course` is an official program of `college`.
const isValidPair = (college, course) => {
  const c = collegeByName(college);
  return Boolean(c && c.programs.some((p) => p.name === course));
};

// Abbreviation for the profile summary / navbar. The saved full name is never changed.
const abbreviate = (course) => {
  const hit = programByName(course);
  return hit ? hit.program.abbr : '';
};

// Plain data for the browser (embedded in the page by the server).
const forClient = () => ({
  yearLevels: YEAR_LEVELS,
  colleges: COLLEGES.map((c) => ({
    name: c.name, code: c.code, label: label(c),
    programs: c.programs.map((p) => ({ name: p.name, abbr: p.abbr }))
  }))
});

module.exports = { COLLEGES, YEAR_LEVELS, collegeByName, programByName, isValidPair, abbreviate, forClient };

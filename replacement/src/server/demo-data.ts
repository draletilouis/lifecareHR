// Fictional people and reference data for the board demo (DEMO_MODE only).
// Ids demo-0..demo-14 are referenced by the board runbook: keep their order, emails and roles stable.
export type DemoRole="HR"|"MANAGER"|"STAFF";
export type DemoPerson={first:string;last:string;role:DemoRole;department:string;title:string;gender:"Female"|"Male";
  base:number;branch?:string;since:number;type?:"PERMANENT"|"CONTRACT"|"CASUAL";probation?:boolean;suspended?:boolean};

// since = years of service (fractions allowed); base = monthly base pay in UGX
export const people:DemoPerson[]=[
  {first:"Grace",last:"Amani",role:"HR",department:"Human Resources",title:"Senior HR Officer",gender:"Female",base:3200000,since:7},
  {first:"Daniel",last:"Okello",role:"HR",department:"Human Resources",title:"HR Officer (Payroll)",gender:"Male",base:2400000,since:4},
  {first:"Ruth",last:"Akello",role:"MANAGER",department:"Nursing",title:"Nursing Officer In-Charge",gender:"Female",base:3800000,since:11},
  {first:"Peter",last:"Luta",role:"MANAGER",department:"Diagnostics",title:"Head of Laboratory & Imaging",gender:"Male",base:4200000,since:9},
  {first:"Miriam",last:"Ayo",role:"MANAGER",department:"Outpatient",title:"Senior Clinical Officer (OPD Head)",gender:"Female",base:3900000,since:8},
  {first:"Joel",last:"Tako",role:"STAFF",department:"Nursing",title:"Enrolled Nurse",gender:"Male",base:1200000,since:3},
  {first:"Sarah",last:"Adia",role:"STAFF",department:"Diagnostics",title:"Laboratory Technologist",gender:"Female",base:1700000,since:5},
  {first:"Isaac",last:"Kato",role:"STAFF",department:"Outpatient",title:"Clinical Officer",gender:"Male",base:2300000,since:6},
  {first:"Anna",last:"Lema",role:"STAFF",department:"Nursing",title:"Registered Nurse",gender:"Female",base:1800000,since:4},
  {first:"David",last:"Ouma",role:"STAFF",department:"Diagnostics",title:"Radiographer",gender:"Male",base:2000000,since:6},
  {first:"Faith",last:"Aro",role:"STAFF",department:"Outpatient",title:"Clinical Officer",gender:"Female",base:2300000,since:2},
  {first:"Samuel",last:"Lado",role:"STAFF",department:"Nursing",title:"Registered Nurse",gender:"Male",base:1800000,since:7},
  {first:"Mary",last:"Amia",role:"STAFF",department:"Diagnostics",title:"Laboratory Assistant",gender:"Female",base:1000000,since:3,type:"CONTRACT"},
  {first:"James",last:"Ido",role:"STAFF",department:"Outpatient",title:"Triage Nurse",gender:"Male",base:1300000,since:5},
  {first:"Esther",last:"Naki",role:"STAFF",department:"Nursing",title:"Enrolled Nurse",gender:"Female",base:1200000,since:2,type:"CONTRACT"},
  // demo-15 onwards
  {first:"Brenda",last:"Atim",role:"HR",department:"Human Resources",title:"Payroll & Benefits Officer",gender:"Female",base:2200000,since:3},
  {first:"Moses",last:"Drileba",role:"MANAGER",department:"Pharmacy",title:"Principal Pharmacist",gender:"Male",base:4500000,since:10},
  {first:"Christine",last:"Ayikoru",role:"MANAGER",department:"Maternity",title:"Senior Midwife In-Charge",gender:"Female",base:3600000,since:12},
  {first:"Patrick",last:"Onzima",role:"STAFF",department:"Human Resources",title:"Records & Admin Assistant",gender:"Male",base:1000000,since:2},
  {first:"Lillian",last:"Avako",role:"STAFF",department:"Nursing",title:"Registered Nurse",gender:"Female",base:1800000,since:5},
  {first:"Ronald",last:"Ezati",role:"STAFF",department:"Nursing",title:"Enrolled Nurse",gender:"Male",base:1200000,since:0.033,type:"CONTRACT",probation:true},
  {first:"Harriet",last:"Anena",role:"STAFF",department:"Nursing",title:"Registered Nurse",gender:"Female",base:1800000,since:6},
  {first:"Collins",last:"Ocen",role:"STAFF",department:"Nursing",title:"Nursing Assistant",gender:"Male",base:900000,since:1,type:"CASUAL"},
  {first:"Florence",last:"Inzikuru",role:"STAFF",department:"Maternity",title:"Registered Midwife",gender:"Female",base:1800000,since:4},
  {first:"Agnes",last:"Ondoa",role:"STAFF",department:"Maternity",title:"Enrolled Midwife",gender:"Female",base:1250000,since:3},
  {first:"Beatrice",last:"Asiimwe",role:"STAFF",department:"Maternity",title:"Registered Midwife",gender:"Female",base:1800000,since:6},
  {first:"Denis",last:"Opio",role:"STAFF",department:"Maternity",title:"Clinical Officer (Obstetrics)",gender:"Male",base:2400000,since:4},
  {first:"Ivan",last:"Mutebi",role:"STAFF",department:"Pharmacy",title:"Pharmacy Technician",gender:"Male",base:1500000,since:3},
  {first:"Gloria",last:"Nakato",role:"STAFF",department:"Pharmacy",title:"Dispenser",gender:"Female",base:1100000,since:2},
  {first:"Emmanuel",last:"Wani",role:"STAFF",department:"Pharmacy",title:"Pharmacy Technician",gender:"Male",base:1500000,since:5},
  {first:"Prossy",last:"Nambi",role:"STAFF",department:"Diagnostics",title:"Sonographer",gender:"Female",base:2100000,since:4},
  {first:"Simon",last:"Adriko",role:"STAFF",department:"Diagnostics",title:"Laboratory Technician",gender:"Male",base:1400000,since:0.11,type:"CONTRACT",probation:true},
  {first:"Winnie",last:"Amandu",role:"STAFF",department:"Outpatient",title:"Enrolled Nurse",gender:"Female",base:1200000,since:3},
  {first:"Godfrey",last:"Bileni",role:"STAFF",department:"Outpatient",title:"Medical Records Assistant",gender:"Male",base:950000,since:4,suspended:true},
  {first:"Janet",last:"Aciro",role:"STAFF",department:"Outpatient",title:"Triage Nurse",gender:"Female",base:1300000,since:2},
  {first:"Robert",last:"Anguzu",role:"STAFF",department:"Human Resources",title:"Office Administrator",gender:"Male",base:1400000,since:6},
  {first:"Doreen",last:"Bako",role:"STAFF",department:"Outpatient",title:"Clinical Officer",gender:"Female",base:2300000,since:3,branch:"nebbi"},
  {first:"Martin",last:"Ojok",role:"STAFF",department:"Outpatient",title:"Enrolled Nurse",gender:"Male",base:1200000,since:2,branch:"nebbi"},
  {first:"Sharon",last:"Nakiru",role:"STAFF",department:"Pharmacy",title:"Dispenser",gender:"Female",base:1100000,since:1,branch:"nebbi",type:"CONTRACT"},
  {first:"Alex",last:"Draru",role:"STAFF",department:"Nursing",title:"Registered Nurse",gender:"Male",base:1800000,since:1},
];

export const reviewGoals:[number,string,string,number,number|null,string|null][]=[
  // [person, framework, goal, target, actual (null = open), feedback]
  [5,"KPI","Complete vital-signs charting for 100% of assigned patients each shift",100,null,null],
  [5,"OKR","Mentor two student nurses through their ward placement",2,null,null],
  [5,"KPI","Infection-control audit compliance score (%)",90,94,"Consistently strong hand-hygiene and charting. Ready to mentor new staff."],
  [8,"KPI","Independent double-check on high-alert medicines (%)",100,100,"No medication errors recorded this quarter. Excellent discipline."],
  [8,"Balanced scorecard","Patient satisfaction rating on Ward 3 (%)",85,null,null],
  [11,"KPI","Complete BLS refresher and pass assessment (%)",80,88,"Passed with distinction; please share learning at the next CME."],
  [6,"KPI","Lab turnaround time within 2 hours for routine samples (%)",90,86,"Slightly below target during reagent stock-out; plan agreed for buffer stock."],
  [9,"OKR","Reduce repeat X-ray exposures below 3%",3,null,null],
  [10,"KPI","OPD patients seen per clinic day",40,44,"Exceeded throughput while keeping documentation complete."],
  [13,"Custom","Triage all walk-in patients within 15 minutes (%)",95,null,null],
  [19,"KPI","Complete discharge summaries before 12:00 (%)",90,null,null],
  [21,"KPI","Pressure-ulcer risk assessments completed on admission (%)",100,97,"Very good. Small gaps on night admissions to address."],
  [24,"KPI","Partographs fully completed for every labour (%)",100,null,null],
  [25,"Balanced scorecard","Postnatal visits completed within 48 hours (%)",90,92,"Commendable follow-up of mothers and newborns."],
  [27,"KPI","Monthly stock reconciliation variance below 2%",2,null,null],
  [28,"KPI","Prescriptions dispensed within 20 minutes (%)",85,81,"Queue times rose during system downtime; improving."],
  [30,"OKR","Introduce standard obstetric ultrasound report template",1,null,null],
  [18,"Custom","Digitise personnel files for all Nursing staff",40,null,null],
];

/** Demo only: one patient's story, in the order it happens. */
export const STORY_STEPS: [as: string, path: string, name: string, what: string][] = [
  ["patient@qatra.example", "/dashboard/requests", "Bilal asks for blood", "His sister Khadija needs one unit of O+. The request waits for the hospital."],
  ["hospital@qatra.example", "/dashboard/requests", "The hospital confirms it", "Open Khadija Bibi, then press Confirm. Matching donors are alerted at once."],
  ["donor@qatra.example", "/dashboard/help", "Ayesha accepts", "Open the O+ blood request at Seaview for one unit, and accept it. Note her six-letter code."],
  ["hospital@qatra.example", "/dashboard", "The desk receives her", "Type the code, press Find donor, then Record donation."],
  ["patient@qatra.example", "/profile", "Bilal sees it arrived", "It is on his profile. Ayesha's profile now shows it too, with a certificate."],
];

/** Demo only: every feature, and the page where it can be tried. `as` is the demo account that opens it. */
export const TOUR: { title: string; as?: string; steps: [path: string, name: string, what: string][] }[] = [
  {
    title: "Anyone, without an account",
    steps: [
      ["/", "Open requests", "Filter what patients need by type and blood group"],
      ["/hospitals", "Hospitals and clinics", "Find an OPD by city, see its days and fee"],
      ["/doctors", "Doctors", "Search by name, speciality or city, and see free times"],
      ["/available", "Available help", "Money, scans, bed rent and equipment that donors have ready"],
      ["/register", "Sign up", "As a donor, a patient's family or a hospital"],
    ],
  },
  {
    title: "Donor: Ayesha, O+",
    as: "donor@qatra.example",
    steps: [
      ["/profile", "Profile", "What she has available and what she gave"],
      ["/dashboard", "Dashboard", "When you can give again, and pausing alerts"],
      ["/dashboard/help", "Patients to help", "Only the needs you can safely meet. Accept one to get a code"],
      ["/dashboard/donations", "Donations", "Your past donation, with a certificate to print"],
      ["/dashboard/card", "Organ donor card", "Your wish to donate after death"],
      ["/notifications", "Alerts", "Calls from hospitals near you"],
    ],
  },
  {
    title: "Supporter: Farhan, money, scans and beds",
    as: "giver@qatra.example",
    steps: [
      ["/profile", "Profile", "Money, X-rays, MRI for 2 people, rent for 50 beds, and what he gave"],
      ["/dashboard/help", "Patients to help", "Money, medicine, equipment and time instead of blood"],
      ["/dashboard/donations", "Donations", "What has been given so far"],
    ],
  },
  {
    title: "Patient's family: Bilal",
    as: "patient@qatra.example",
    steps: [
      ["/profile", "Profile", "What his patients received"],
      ["/dashboard/requests", "Your requests", "One waiting for the hospital, one half met, one complete"],
      ["/requests/new", "Ask for help", "Blood, money, medicine, equipment, milk, time or an organ"],
      ["/dashboard/appointments", "Appointments", "Move or cancel a booking, or add it to a calendar"],
      ["/doctors", "Book a doctor", "Choose a doctor, a day and a time"],
      ["/hospitals", "Get an OPD token", "Open Seaview and take the next number"],
    ],
  },
  {
    title: "Hospital: Seaview Teaching Hospital",
    as: "hospital@qatra.example",
    steps: [
      ["/dashboard", "Desk", "Enter a donor's code and record the donation"],
      ["/dashboard/requests", "Requests", "Confirm or reject a request, and ask donors who have what it needs"],
      ["/dashboard/opd", "Doctors and OPD", "Add a doctor, open a queue, call patients, add walk-ins"],
      ["/dashboard/donations", "Donations", "Who is coming today and what was given"],
      ["/dashboard/stock", "Blood stock", "Your units, and hospitals that can spare some"],
      ["/dashboard/staff", "Staff", "A login for each worker"],
      ["/dashboard/activity", "Activity", "Who did what, with records to download"],
    ],
  },
  {
    title: "Hospital staff: Nurse Rabia",
    as: "staff@qatra.example",
    steps: [["/dashboard", "Desk", "The same desk, but without managing staff"]],
  },
  {
    title: "Admin",
    as: "admin@qatra.example",
    steps: [
      ["/dashboard/hospitals", "Hospitals", "Check New Town Clinic's licence and approve it"],
      ["/dashboard/accounts", "Accounts", "Find any account"],
      ["/dashboard/activity", "Activity", "Everything that happened, with reports"],
    ],
  },
];

import { getSay, titled } from "@/lib/i18n/server";

export const generateMetadata = titled("Privacy notice");

export default async function Privacy() {
  const tr = await getSay();
  return tr(
    <div className="medium prose">
      <h1>Privacy notice</h1>
      <p className="lead">Qatra holds health details, so it asks for as little as it can and shows them to as few people as it can.</p>
      <h2>What we keep</h2>
      <ul>
        <li><strong>Everyone:</strong> name, email, phone, country and city. Your password is stored only in a scrambled form that we cannot read.</li>
        <li><strong>Blood donors:</strong> blood group, gender, date of birth, weight and donation dates. We use them to check that giving is safe for you and suits the patient.</li>
        <li><strong>Families:</strong> the patient&apos;s name, what they need, the hospital and your note.</li>
        <li><strong>Hospital staff:</strong> name, work email and what they did for the hospital. The name stays in the activity list after they leave.</li>
        <li><strong>Patients who book a visit:</strong> the patient&apos;s name, a phone number, the doctor or department, the day, the time and the token number. We never ask why you are going, but the department can hint at it.</li>
        <li><strong>Organ donor card holders:</strong> the organs you chose and your family contact.</li>
      </ul>
      <h2>Who sees it</h2>
      <ul>
        <li><strong>The public</strong> sees what is needed, the hospital, the city and the date. It also sees each hospital&apos;s address and phone, its doctors and OPD hours, which times are free, and the token numbers in today&apos;s queue. Never a patient&apos;s name, a note or a private phone number. If you list something you can give, the public sees what it is, how much and your city, but not your name.</li>
        <li><strong>The hospital</strong> named in a request sees the patient, the family&apos;s contact, and the name, number and planned visit of each donor who accepts. It can download these records.</li>
        <li><strong>Verified hospitals</strong> can open a donor&apos;s profile: the name, city, what they can give and what they gave. They see a family&apos;s profile only if that family asked them, and only what was received at that hospital.</li>
        <li><strong>The family</strong> sees a donor&apos;s first name only.</li>
        <li><strong>Hospitals with your organ card code</strong> can open your card. We tell you each time.</li>
        <li><strong>Other verified hospitals</strong> in the same country see how much blood a hospital has in stock.</li>
        <li><strong>The site&apos;s admin</strong> sees hospital details, a list of actions, and each account&apos;s number, type, city and joining date. For donors and families, that never includes the name, contact or health details.</li>
      </ul>
      <p>We do not sell your details or use them for advertising. Our hosting, database and email providers store or carry them for us.</p>
      <h2>Your choices</h2>
      <ul>
        <li>Change your details, pause alerts or stop emails on your profile at any time.</li>
        <li>Delete a donor or family account on your profile. Your name, contact and health details are removed at once. Hospitals keep anonymous counts of what they received.</li>
        <li>Alerts are deleted after one year.</li>
      </ul>
      <h2>Cookies</h2>
      <p>We use two cookies: one keeps you logged in, and one remembers your language. There are no tracking cookies.</p>
    </div>
  );
}

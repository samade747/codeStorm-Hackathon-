import Link from "next/link";

export default function NotFound() {
  return (
    <div className="narrow">
      <h1>Nothing here</h1>
      <p>This page does not exist, or the hospital has not confirmed the request yet.</p>
      <Link href="/" className="btn">See open requests</Link>
    </div>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { RegisterForm } from "@/components/RegisterForm";
import { currentUser } from "@/lib/auth";
import { today } from "@/lib/blood";
import { countryOptions, currencyOptions, zoneOptions } from "@/lib/places";

export const metadata = { title: "Sign up" };

export default async function Register({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  if (await currentUser()) redirect("/dashboard");
  const { role = "donor" } = await searchParams;
  return (
    <div className="medium">
      <h1>Sign up</h1>
      <RegisterForm key={role} countries={countryOptions()} currencies={currencyOptions()} zones={zoneOptions()} today={today()} initial={role} />
      <p>Already have an account? <Link href="/login">Log in</Link></p>
    </div>
  );
}

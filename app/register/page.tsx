import { getSay, titled } from "@/lib/i18n/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { RegisterForm } from "@/components/RegisterForm";
import { currentUser } from "@/lib/auth";
import { today } from "@/lib/blood";
import { safeNext, withNext } from "@/lib/next";
import { countryOptions, currencyOptions, zoneOptions } from "@/lib/places";

export const generateMetadata = titled("Sign up");

export default async function Register({ searchParams }: { searchParams: Promise<{ role?: string; next?: string }> }) {
  const tr = await getSay();
  const { role = "donor", next: asked } = await searchParams;
  const next = safeNext(asked);
  if (await currentUser()) redirect(next ?? "/dashboard");
  return tr(
    <div className="medium">
      <h1>Sign up</h1>
      <RegisterForm key={role} countries={countryOptions()} currencies={currencyOptions()} zones={zoneOptions()} today={today()} initial={role} next={next} />
      <p>Already have an account? <Link href={withNext("/login", next)}>Log in</Link></p>
    </div>
  );
}

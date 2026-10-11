import { useEffect } from "react";
import { Link } from "wouter";
import policy from "../../../../lib/legal/privacy-policy.json";

export default function PrivacyPolicyPage() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = "Privacy Policy | Perfusion";
    return () => { document.title = previousTitle; };
  }, []);

  return (
    <main className="min-h-screen bg-[#FDF6F1] px-5 py-8 text-[#2D2325]">
      <article className="mx-auto max-w-3xl rounded-2xl border border-[#EDE3DC] bg-white p-6 sm:p-10">
        <Link href="/login" className="text-sm font-semibold text-[#7A2E4D] hover:underline" data-testid="privacy-back-login">
          ← Back to Login
        </Link>
        <h1 className="mt-6 text-2xl font-bold">{policy[0]}</h1>
        <p className="mt-2 text-lg font-semibold text-[#7A2E4D]">{policy[1]}</p>
        {policy.slice(2).map((paragraph, index) =>
          /^\d+\.\s/.test(paragraph) ? (
            <h2 key={index} className="mb-3 mt-7 text-lg font-semibold">{paragraph}</h2>
          ) : (
            <p key={index} className="mt-3 whitespace-pre-wrap break-words text-sm leading-7">{paragraph}</p>
          ),
        )}
      </article>
    </main>
  );
}

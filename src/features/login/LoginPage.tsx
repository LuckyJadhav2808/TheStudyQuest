"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight, Eye, EyeSlash } from "@phosphor-icons/react";
import { Segmented } from "@/components/ui/misc";
import { Field, Select } from "@/components/ui/fields";
import { HorizonDotGlow } from "@/components/ui/HorizonDotGlow";
import { SeededAvatar } from "@/components/illustrations/SeededAvatar";
import { firebaseConfigured, emailSignIn, googleSignIn } from "@/core/firebase";
import { db } from "@/core/db";
import { ensureProfile, updateSettings } from "@/core/settings";
import { StrobiFace } from "@/features/strobi/StrobiFace";
import { adoptEgg } from "@/features/pets/PetsPage";
import { PetSprite } from "@/features/pets/PetSprite";
import { SPECIES } from "@/features/pets/petLogic";
import { strobiSay } from "@/features/strobi/toast";
import { ensureAccountIsolation, fetchCloudSession, syncWithCloud } from "@/lib/cloudSync";

const GOALS = ["Ace my exams", "Crack GATE or GRE", "Prepare for UPSC", "Land an SDE job", "Learn to code"];

type CardTab = "signin" | "signup" | "character" | "guest";

export function LoginPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [goal, setGoal] = useState(GOALS[0]);
  const [seed, setSeed] = useState("strobi");
  const [species, setSpecies] = useState<string>(SPECIES[0].id);
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [tab, setTab] = useState<CardTab>("signin");
  const [sbConfigured, setSbConfigured] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [focusField, setFocusField] = useState<"none" | "email" | "pw">("none");

  useEffect(() => {
    router.prefetch("/");
    void fetchCloudSession().then((r) => {
      setSbConfigured(r.configured);
      if (!r.configured && !firebaseConfigured) setTab("guest");
    });
  }, [router]);

  const guest = async () => {
    await ensureProfile();
    await updateSettings({ name: name.trim() || "Guest", profileCreated: true });
    router.push("/");
  };

  const finish = async () => {
    await ensureProfile();
    await updateSettings({ name: name.trim() || "Scholar", goal, avatarSeed: seed, profileCreated: true });
    if ((await db.pets.count()) === 0) {
      await adoptEgg(species, SPECIES.find((s) => s.id === species)?.name ?? "Buddy", true);
    }
    router.push("/");
  };

  const cloud = async (fn: () => Promise<string | null>) => {
    setFormError(null);
    const n = await fn();
    if (n) {
      await ensureProfile();
      await updateSettings({ name: n, profileCreated: true });
      router.push("/");
    } else {
      const msg = "Sign-in did not complete. Guest Mode always works.";
      setFormError(msg);
      strobiSay(msg, "error");
    }
  };

  const supabaseAuth = async (e: React.FormEvent, mode: "signin" | "signup") => {
    e.preventDefault();
    setFormError(null);
    if (!email.trim() || pw.length < 6) {
      const msg = "Enter a valid email and password (6+ chars).";
      setFormError(msg);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password: pw,
          mode,
          name: name.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { user?: { name: string }; error?: string };
      if (!res.ok || !data.user) {
        const msg = data.error || "Sign-in failed. Check your email and password.";
        setFormError(msg);
        setBusy(false);
        return;
      }
      await ensureProfile();
      await updateSettings({
        name: data.user.name,
        profileCreated: true,
        ...(mode === "signin" ? { onboarded: true } : {}),
      });
      if (mode === "signin") {
        try {
          localStorage.setItem("sq-onboarded", "1");
        } catch {
          /* ignore */
        }
      }
      strobiSay(`Signed in as ${data.user.name}`, "tip");
      router.push("/");
      void fetchCloudSession()
        .then((s) => (s.user?.id ? ensureAccountIsolation(s.user.id) : undefined))
        .then(() => syncWithCloud())
        .then((synced) => {
          if (synced?.needsSchema) strobiSay("Run supabase/schema.sql to enable table sync.", "tip");
        })
        .catch(() => undefined);
    } catch {
      setFormError("Could not reach the auth server. Try again or use Guest Mode.");
    }
    setBusy(false);
  };

  const hasCloud = sbConfigured || firebaseConfigured;
  const strobiMood = focusField === "pw" ? "sleepy" : focusField === "email" ? "cheering" : "happy";
  const authMode: "signin" | "signup" = tab === "signup" ? "signup" : "signin";

  const tabOptions = hasCloud
    ? [
        { value: "signin", label: "Sign In" },
        { value: "signup", label: "Create Account" },
        { value: "character", label: "Buddy" },
      ]
    : [
        { value: "guest", label: "Quick Start" },
        { value: "character", label: "Create Buddy" },
      ];

  return (
    <div className="relative min-h-[100dvh] w-full overflow-hidden bg-canvas text-fg flex flex-col">
      <HorizonDotGlow obsidianOnly />
      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center justify-between px-5 pt-5 pb-2">
        <span className="font-display text-xl font-extrabold tracking-tight text-fg">StudyQuest</span>
        <span className="text-[13px] font-medium text-muted">Offline-first study workspace</span>
      </header>

      <main className="relative z-10 mx-auto grid w-full max-w-5xl flex-1 items-center gap-8 px-5 py-6 lg:grid-cols-[1.15fr_0.85fr] lg:gap-12">
        {/* Left Editorial Stage */}
        <section className="flex flex-col items-start gap-5">
          <div className="inline-flex items-center gap-3 rounded-full bg-primary/25 pr-4 p-1.5">
            <div className="grid size-12 place-items-center rounded-full bg-primary shadow-2xs">
              <StrobiFace mood={strobiMood} size={42} />
            </div>
            <span className="text-[13px] font-bold text-fg">
              {focusField === "pw"
                ? "Strobi is looking away for your password"
                : focusField === "email"
                ? "Strobi is ready when you are"
                : "Your study buddy is waiting"}
            </span>
          </div>

          <h1 className="font-display text-balance text-[clamp(2.4rem,4.6vw,3.85rem)] font-extrabold leading-[0.98] tracking-[-0.03em] text-fg">
            Turn daily study into a quest.
          </h1>

          <p className="max-w-md text-[15px] leading-relaxed text-muted">
            Focus sprints, spaced repetition, and offline-first notes in one calm workspace.
          </p>
        </section>

        {/* Right Focused Action Card */}
        <section className="w-full rounded-[28px] border-[1.5px] border-border-strong bg-surface p-6 sm:p-7 shadow-sm">
          <div className="mb-5 flex justify-center">
            <Segmented
              value={tab}
              onChange={(v) => {
                setFormError(null);
                setTab(v as CardTab);
              }}
              options={tabOptions}
            />
          </div>

          {(tab === "signin" || tab === "signup") && hasCloud ? (
            <div className="flex flex-col gap-3">
              {sbConfigured && (
                <form onSubmit={(e) => void supabaseAuth(e, authMode)} className="flex flex-col gap-3">
                  {authMode === "signup" && (
                    <Field label="Your name">
                      <input
                        className="input text-base sm:text-sm"
                        type="text"
                        autoComplete="name"
                        placeholder="Alex"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        onFocus={() => setFocusField("none")}
                        onBlur={() => setFocusField("none")}
                      />
                    </Field>
                  )}

                  <Field label="Email">
                    <input
                      className="input text-base sm:text-sm"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onFocus={() => setFocusField("email")}
                      onBlur={() => setFocusField("none")}
                    />
                  </Field>

                  <Field label="Password">
                    <div className="relative">
                      <input
                        className="input pr-11 text-base sm:text-sm"
                        type={showPw ? "text" : "password"}
                        autoComplete={authMode === "signup" ? "new-password" : "current-password"}
                        placeholder="At least 6 characters"
                        value={pw}
                        onChange={(e) => setPw(e.target.value)}
                        onFocus={() => setFocusField("pw")}
                        onBlur={() => setFocusField("none")}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPw((v) => !v)}
                        aria-label={showPw ? "Hide password" : "Show password"}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 grid size-10 sm:size-8 place-items-center rounded-full text-muted hover:text-fg"
                      >
                        {showPw ? <EyeSlash size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </Field>

                  {formError && (
                    <p
                      role="alert"
                      className="rounded-2xl border border-[var(--danger-border,var(--border-strong))] bg-[var(--danger-tint,var(--soft))] px-3.5 py-2 text-[13px] font-semibold text-[var(--danger-text,var(--fg))]"
                    >
                      {formError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="btn btn-lime mt-1 w-full !min-h-12 text-sm font-extrabold"
                  >
                    {busy ? "Signing in..." : authMode === "signup" ? "Create account" : "Sign in"}
                    <ArrowRight size={16} weight="bold" />
                  </button>
                </form>
              )}

              {firebaseConfigured && (
                <div className="space-y-2 border-t border-line/40 pt-3">
                  <button
                    type="button"
                    className="btn w-full rounded-full border border-line bg-soft text-fg text-[13px] font-bold !min-h-11"
                    onClick={() => void cloud(googleSignIn)}
                  >
                    Continue with Google
                  </button>
                  {!sbConfigured && (
                    <div className="space-y-2">
                      <input
                        className="input text-base sm:text-sm"
                        type="email"
                        autoComplete="email"
                        placeholder="Email"
                        aria-label="Email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                      <input
                        className="input text-base sm:text-sm"
                        type="password"
                        autoComplete="current-password"
                        placeholder="Password"
                        aria-label="Password"
                        value={pw}
                        onChange={(e) => setPw(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-lime w-full !min-h-11 text-sm font-extrabold"
                        onClick={() => void cloud(() => emailSignIn(email, pw))}
                      >
                        Sign in with email
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="border-t border-line/40 pt-3 text-center">
                <button
                  type="button"
                  onClick={() => void guest()}
                  className="inline-flex min-h-[44px] items-center justify-center px-4 text-[13px] font-bold text-muted hover:text-fg transition-colors"
                >
                  Continue without an account (Guest Mode)
                </button>
              </div>
            </div>
          ) : tab === "guest" ? (
            <div className="flex flex-col gap-3">
              <Field label="Your name (optional)">
                <input
                  className="input text-base sm:text-sm"
                  type="text"
                  autoComplete="name"
                  placeholder="Guest"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <button
                type="button"
                onClick={() => void guest()}
                className="btn btn-lime w-full !min-h-12 text-sm font-extrabold"
              >
                Start studying
                <ArrowRight size={16} weight="bold" />
              </button>
              <p className="text-center text-[13px] text-muted">
                Everything saves locally in your browser.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="space-y-3">
                {step === 0 && (
                  <>
                    <Field label="What should I call you?">
                      <input
                        className="input text-base sm:text-sm"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Your name"
                      />
                    </Field>
                    <Field label="Buddy look">
                      <div className="flex items-center gap-2.5">
                        <SeededAvatar seed={seed || "strobi"} size={40} className="shrink-0" />
                        <input
                          className="input text-base sm:text-sm"
                          value={seed}
                          onChange={(e) => setSeed(e.target.value)}
                          placeholder="e.g. strobi"
                        />
                      </div>
                    </Field>
                  </>
                )}
                {step === 1 && (
                  <Field label="Primary goal">
                    <Select
                      value={goal}
                      onChange={setGoal}
                      options={GOALS.map((g) => ({ value: g, label: g }))}
                    />
                  </Field>
                )}
                {step === 2 && (
                  <>
                    <p className="text-[13px] font-medium text-muted">
                      Choose your starting egg. It is free and yours to raise.
                    </p>
                    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Starting egg">
                      {SPECIES.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          role="radio"
                          aria-checked={species === s.id}
                          onClick={() => setSpecies(s.id)}
                          className={`tile flex flex-col items-center border-[1.5px] p-2.5 transition-colors ${
                            species === s.id
                              ? "border-border-strong bg-primary text-on-primary"
                              : "border-line/40 bg-soft/40 hover:bg-soft"
                          }`}
                        >
                          <PetSprite species={s.id} stage={0} size={48} />
                          <span className="mt-1 text-[13px] font-bold">{s.name}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  className="btn btn-sm !min-h-11 px-4 text-[13px] font-bold disabled:opacity-40"
                  disabled={step === 0}
                  onClick={() => setStep(step - 1)}
                >
                  Back
                </button>
                {step < 2 ? (
                  <button
                    type="button"
                    className="btn btn-lime btn-sm !min-h-11 px-6 text-[13px] font-extrabold"
                    onClick={() => setStep(step + 1)}
                  >
                    Next ({step + 1}/3)
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-lime btn-sm !min-h-11 px-6 text-[13px] font-extrabold"
                    onClick={() => void finish()}
                  >
                    Start my quest
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

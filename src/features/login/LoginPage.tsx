"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  CheckCircle,
  Code,
  Eye,
  EyeSlash,
  Flame,
  Shuffle,
  Sparkle,
  Timer,
} from "@phosphor-icons/react";
import { Segmented } from "@/components/ui/misc";
import { Field } from "@/components/ui/fields";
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

const GOALS = [
  { id: "Ace my exams", hint: "Mock papers & spaced recall" },
  { id: "Crack GATE or GRE", hint: "Timed drills & formula mastery" },
  { id: "Prepare for UPSC", hint: "Deep notes & revision loops" },
  { id: "Land an SDE job", hint: "DSA, Python & system design" },
  { id: "Learn to code", hint: "Interactive code arena & tutor" },
];

const SEEDS = ["strobi", "nova", "pixel", "atlas", "echo", "kairo"];

const HIGHLIGHTS = [
  {
    icon: Sparkle,
    title: "Active AI Tutor",
    desc: "Probe → Plan → Teach → Practice",
    tint: "bg-[var(--domain-notes-tint)]",
  },
  {
    icon: Timer,
    title: "Orbital Flow & XP",
    desc: "Focus sprints, streaks & quests",
    tint: "bg-[var(--domain-focus-tint)]",
  },
  {
    icon: Code,
    title: "Notes & Code Arena",
    desc: "Offline-first Markdown, KaTeX & Python",
    tint: "bg-[var(--domain-quests-tint)]",
  },
];

type CardTab = "signin" | "signup" | "character" | "guest";

export function LoginPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [goal, setGoal] = useState(GOALS[0].id);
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

  const randomizeSeed = () => {
    const others = SEEDS.filter((s) => s !== seed);
    setSeed(others[Math.floor(Math.random() * others.length)] ?? "strobi");
  };

  const hasCloud = sbConfigured || firebaseConfigured;
  const strobiMood =
    focusField === "pw"
      ? "sleepy"
      : focusField === "email"
        ? "cheering"
        : tab === "character"
          ? "celebrate"
          : "happy";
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

      {/* Theme-matched Studio Arcs & Ambient Aura */}
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute -left-24 -top-24 size-[420px] rounded-full opacity-35"
          style={{ background: "radial-gradient(circle, var(--primary) 0%, transparent 68%)" }}
        />
        <div
          className="absolute -bottom-32 -right-20 size-[460px] rounded-full opacity-25"
          style={{ background: "radial-gradient(circle, var(--domain-stats-accent, #1FD6C1) 0%, transparent 68%)" }}
        />
        <div className="absolute -right-24 -top-24 size-[380px] rounded-full border border-fg/10 hidden lg:block" />
        <div className="absolute -right-36 -top-36 size-[520px] rounded-full border border-dashed border-fg/10 hidden lg:block" />
      </div>

      {/* Header */}
      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between px-5 pt-5 pb-2">
        <div className="flex items-center gap-2.5">
          <div className="grid size-9 place-items-center rounded-full bg-surface-inverse text-on-inverse shadow-2xs">
            <StrobiFace mood="happy" size={28} />
          </div>
          <span className="font-display text-xl font-extrabold tracking-tight text-fg">StudyQuest</span>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/85 px-3 py-1 text-xs font-semibold text-muted">
            <Flame size={13} weight="fill" className="text-[var(--domain-quests-accent,#FF8B4A)]" />
            Offline-first study OS
          </span>
          {hasCloud && (
            <button
              type="button"
              onClick={() => void guest()}
              className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-bold text-fg transition-colors hover:bg-surface-2"
            >
              Guest Mode
            </button>
          )}
        </div>
      </header>

      {/* Main Split Stage */}
      <main className="relative z-10 mx-auto grid w-full max-w-6xl flex-1 items-center gap-8 px-5 py-6 lg:grid-cols-[1.1fr_0.9fr] lg:gap-12">
        {/* Left Editorial & Interactive Showcase */}
        <section className="flex flex-col items-start gap-5">
          <div className="inline-flex items-center gap-3 rounded-full border border-border-strong/25 bg-surface/90 pr-4 p-1.5 shadow-2xs">
            <div className="grid size-11 place-items-center rounded-full bg-primary shadow-2xs">
              <StrobiFace mood={strobiMood} size={38} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-fg leading-tight">
                {focusField === "pw"
                  ? "Strobi is looking away for your password"
                  : focusField === "email"
                    ? "Strobi is ready when you are"
                    : tab === "character"
                      ? "Pick a name, look & starter egg"
                      : "Your AI study companion is ready"}
              </p>
              <p className="text-[11px] font-medium text-muted">Move your cursor — Strobi watches along</p>
            </div>
          </div>

          <div className="space-y-3">
            <h1 className="font-display text-balance text-[clamp(2.35rem,4.5vw,3.75rem)] font-extrabold leading-[0.98] tracking-[-0.03em] text-fg">
              Turn daily study into a quest.
            </h1>
            <p className="max-w-lg text-[15px] leading-relaxed text-muted">
              Active Socratic tutoring, orbital focus sprints, spaced-repetition flashcards, and a local Python &amp; web arena — all saved locally first.
            </p>
          </div>

          {/* 3 Workspace Capability Cards */}
          <div className="grid w-full max-w-xl grid-cols-1 gap-2.5 sm:grid-cols-3 pt-1">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className={`rounded-[20px] border border-line/80 ${item.tint} p-3.5 transition-transform duration-150 hover:-translate-y-0.5 motion-reduce:transform-none`}
                >
                  <div className="mb-2 grid size-8 place-items-center rounded-full bg-surface text-fg shadow-2xs">
                    <Icon size={16} weight="duotone" />
                  </div>
                  <p className="text-xs font-extrabold text-fg leading-snug">{item.title}</p>
                  <p className="mt-0.5 text-[11px] font-medium text-muted leading-snug">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right Elevated Action Card */}
        <section className="relative w-full overflow-hidden rounded-[28px] border-[1.5px] border-border-strong bg-surface p-6 sm:p-7 shadow-md">
          {/* Subtle top-right card Studio Arc */}
          <div
            aria-hidden
            className="pointer-events-none absolute -right-12 -top-12 size-40 rounded-full opacity-25"
            style={{ background: "radial-gradient(circle, var(--primary) 0%, transparent 70%)" }}
          />

          <div className="relative z-10">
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
              <div className="flex flex-col gap-4">
                <div className="rounded-[20px] border border-line bg-surface-2/70 p-3.5 space-y-1">
                  <p className="text-xs font-extrabold text-fg">Instant local workspace</p>
                  <p className="text-xs text-muted leading-relaxed">
                    Jump straight into StudyQuest. No sign-up required — sync to cloud anytime later.
                  </p>
                </div>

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
                  className="btn btn-lime w-full !min-h-12 text-sm font-extrabold shadow-sm"
                >
                  Start studying
                  <ArrowRight size={16} weight="bold" />
                </button>

                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 pt-1 text-[11px] font-semibold text-muted">
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle size={13} weight="fill" className="text-[var(--lime-800,#5E7A00)] dark:text-primary" />
                    Saved in IndexedDB
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle size={13} weight="fill" className="text-[var(--lime-800,#5E7A00)] dark:text-primary" />
                    Works offline
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle size={13} weight="fill" className="text-[var(--lime-800,#5E7A00)] dark:text-primary" />
                    Free starter egg
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {/* 3-Step Visual Progress Bar */}
                <div className="flex items-center gap-1.5">
                  {["Profile", "Goal", "Starter Egg"].map((lbl, idx) => (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => setStep(idx)}
                      className="flex-1 text-left group"
                    >
                      <div
                        className={`h-1.5 rounded-full transition-colors duration-200 ${
                          idx <= step ? "bg-primary" : "bg-surface-2"
                        }`}
                      />
                      <span
                        className={`mt-1 block text-[11px] font-bold ${
                          idx === step ? "text-fg" : "text-muted"
                        }`}
                      >
                        {idx + 1}. {lbl}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="space-y-3 min-h-[168px]">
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
                      <Field label="Buddy avatar">
                        <div className="flex items-center gap-2.5">
                          <div className="grid size-11 shrink-0 place-items-center rounded-2xl border border-line bg-surface-2">
                            <SeededAvatar seed={seed || "strobi"} size={36} />
                          </div>
                          <input
                            className="input text-base sm:text-sm"
                            value={seed}
                            onChange={(e) => setSeed(e.target.value)}
                            placeholder="e.g. strobi"
                          />
                          <button
                            type="button"
                            onClick={randomizeSeed}
                            aria-label="Randomize avatar"
                            title="Randomize avatar"
                            className="grid size-10 shrink-0 place-items-center rounded-full border border-line bg-surface-2 text-fg transition-colors hover:bg-primary hover:text-on-primary"
                          >
                            <Shuffle size={16} weight="bold" />
                          </button>
                        </div>
                      </Field>
                    </>
                  )}
                  {step === 1 && (
                    <div className="space-y-2" role="radiogroup" aria-label="Primary goal">
                      {GOALS.map((g) => {
                        const selected = goal === g.id;
                        return (
                          <button
                            key={g.id}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            onClick={() => setGoal(g.id)}
                            className={`flex w-full items-center justify-between rounded-2xl border px-3.5 py-2 text-left transition-colors ${
                              selected
                                ? "border-border-strong bg-primary/35 text-fg"
                                : "border-line bg-surface-2/60 text-fg hover:bg-surface-2"
                            }`}
                          >
                            <div>
                              <p className="text-xs font-extrabold">{g.id}</p>
                              <p className="text-[11px] text-muted">{g.hint}</p>
                            </div>
                            {selected && <CheckCircle size={16} weight="fill" className="shrink-0 text-fg" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {step === 2 && (
                    <>
                      <p className="text-[13px] font-medium text-muted">
                        Choose your starting egg. It hatches as you complete focus blocks.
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
                                : "border-line/50 bg-surface-2/60 hover:bg-surface-2"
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

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-line/40">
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
                      <ArrowRight size={14} weight="bold" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-lime btn-sm !min-h-11 px-6 text-[13px] font-extrabold"
                      onClick={() => void finish()}
                    >
                      Start my quest
                      <ArrowRight size={14} weight="bold" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

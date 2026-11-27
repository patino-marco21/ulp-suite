import { AtSign, ClipboardPaste, Key, KeyRound, ListChecks, Phone, Search, User } from "lucide-react"
import type { ReactNode } from "react"
import { ConfidenceGuide } from "@/components/linked-confidence"

function Step({ n, icon, title, children }: { n: number; icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <li className="flex flex-1 items-start gap-3 rounded-lg border p-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">{icon}</span>
      <span className="text-sm">
        <span className="block font-medium">{n}. {title}</span>
        <span className="text-muted-foreground">{children}</span>
      </span>
    </li>
  )
}

function Kind({ icon, name, children }: { icon: ReactNode; name: string; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3 rounded-lg border p-3">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">{icon}</span>
      <span className="text-sm">
        <span className="block font-medium">{name}</span>
        <span className="text-muted-foreground">{children}</span>
      </span>
    </li>
  )
}

/** What the page is for, shown while the results are empty: three steps, what can be pasted and what comes back, and how to read the levels. */
export function LinkedGuide({ mode }: { mode: "logins" | "password" }) {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 py-6">
      {mode === "logins" ? (
        <>
          <div>
            <h2 className="text-lg font-semibold">See everything linked to a login</h2>
            <p className="mt-1 text-sm text-muted-foreground">Paste an e-mail, a username or a phone number. It is recognized by what it looks like.</p>
          </div>
          <ol className="flex flex-col gap-2 sm:flex-row">
            <Step n={1} icon={<ClipboardPaste className="h-4 w-4" />} title="Paste">one login, or a list of up to 200, one per line.</Step>
            <Step n={2} icon={<Search className="h-4 w-4" />} title="Look up">press the button, or Ctrl+Enter in the box.</Step>
            <Step n={3} icon={<ListChecks className="h-4 w-4" />} title="Read the answer">the logins that look like the same person, with the reason.</Step>
          </ol>
          <div>
            <h3 className="mb-2 text-sm font-semibold">What you can paste</h3>
            <ul className="grid gap-2 sm:grid-cols-2">
              <Kind icon={<AtSign className="h-4 w-4" />} name="An e-mail address">finds the usernames that go with it.</Kind>
              <Kind icon={<User className="h-4 w-4" />} name="A username">finds the e-mail addresses it goes with.</Kind>
              <Kind icon={<Phone className="h-4 w-4" />} name="A phone number">is cleaned of spaces, dashes and brackets, then looked up like a username.</Kind>
              <Kind icon={<Key className="h-4 w-4" />} name="A login with its password">written alice_w:the-password finds the e-mail that uses the same password: the strongest link the search has.</Kind>
            </ul>
            <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
              <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              A password alone: switch the box to “A password” to see every login that uses it.
            </p>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">How sure the links are</h3>
            <div className="rounded-lg border p-4"><ConfidenceGuide /></div>
          </div>
          <div className="flex flex-col gap-1.5 rounded-lg border bg-muted/20 p-4 text-sm text-muted-foreground">
            <p><span className="font-medium text-foreground">One login</span> opens its overview right here: who else it may be, where it appears, and which passwords it uses.</p>
            <p><span className="font-medium text-foreground">A list</span> is checked one by one. Open any of them for the full overview.</p>
            <p className="text-xs">Nothing you enter goes into the address bar or browser storage. Results are gone when you reload; Export CSV keeps them.</p>
          </div>
        </>
      ) : (
        <>
          <div>
            <h2 className="text-lg font-semibold">See who uses a password</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Type or paste the password exactly as it is and press Find logins. It is shown, not hidden, and goes only to this app.
            </p>
          </div>
          <ol className="flex flex-col gap-2 sm:flex-row">
            <Step n={1} icon={<ClipboardPaste className="h-4 w-4" />} title="Paste">the password, as it is.</Step>
            <Step n={2} icon={<Search className="h-4 w-4" />} title="Find logins">press the button, or Enter in the box.</Step>
            <Step n={3} icon={<ListChecks className="h-4 w-4" />} title="Read the answer">a count of every login and site that uses it, then the logins themselves.</Step>
          </ol>
          <p className="text-sm text-muted-foreground">Open a login for its overview, or look it up as a login to find the accounts linked to it.</p>
        </>
      )}
    </div>
  )
}

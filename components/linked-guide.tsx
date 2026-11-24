import { AtSign, Key, KeyRound, Phone, User } from "lucide-react"
import type { ReactNode } from "react"

function Item({ icon, name, children }: { icon: ReactNode; name: string; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">{icon}</span>
      <span className="text-sm">
        <span className="font-medium">{name}</span>
        <span className="text-muted-foreground"> {children}</span>
      </span>
    </li>
  )
}

/** What the page is for, shown while the results are empty: what can be pasted and what comes back, in the order a person asks. */
export function LinkedGuide({ mode }: { mode: "logins" | "password" }) {
  return (
    <div className="mx-auto flex h-full max-w-xl flex-col justify-center gap-5 py-6">
      {mode === "logins" ? (
        <>
          <div>
            <h2 className="text-base font-semibold">See everything linked to a login</h2>
            <p className="mt-1 text-sm text-muted-foreground">Paste something in the box and press Look up. It is recognized by what it looks like.</p>
          </div>
          <ul className="flex flex-col gap-3">
            <Item icon={<AtSign className="h-4 w-4" />} name="An e-mail address">finds the usernames that go with it.</Item>
            <Item icon={<User className="h-4 w-4" />} name="A username">finds the e-mail addresses it goes with.</Item>
            <Item icon={<Phone className="h-4 w-4" />} name="A phone number">is cleaned of spaces, dashes and brackets, then looked up like a username.</Item>
            <Item icon={<Key className="h-4 w-4" />} name="A login with its password">written alice_w:the-password (also one per line in a .txt) finds the e-mail address that uses the same password: the strongest link the search has.</Item>
            <Item icon={<KeyRound className="h-4 w-4" />} name="A password alone">switch the box to “A password” to see every login that uses it.</Item>
          </ul>
          <div className="flex flex-col gap-1.5 rounded-md border bg-muted/20 p-3 text-xs text-muted-foreground">
            <p><span className="font-medium text-foreground">One login</span> opens its overview right here: what the table holds, the logins linked to it, and who shares its passwords.</p>
            <p><span className="font-medium text-foreground">A list</span> (up to 200, one per line, or a .txt file) is checked one by one. Open any of them for the full overview.</p>
            <p>Nothing you enter goes into the address bar or browser storage. Results are gone when you reload; Export CSV keeps them.</p>
          </div>
        </>
      ) : (
        <>
          <div>
            <h2 className="text-base font-semibold">See who uses a password</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Type or paste the password exactly as it is and press Find logins. It is shown, not hidden, and goes only to this app.
            </p>
          </div>
          <div className="flex flex-col gap-1.5 rounded-md border bg-muted/20 p-3 text-xs text-muted-foreground">
            <p><span className="font-medium text-foreground">First</span> a count of every login and site that uses it, all time.</p>
            <p><span className="font-medium text-foreground">Then</span> the logins themselves. Open one for its overview, or look it up as a login to find the accounts linked to it.</p>
          </div>
        </>
      )}
    </div>
  )
}

// The privacy, terms, cookies and PAIA manual pages (iterations 134, 137): drafts for the owner and their lawyer. The
// facts and the gaps are in shared/legal.mjs. App.jsx shows them to administrators only until
// LEGAL_PUBLISHED (shared/pages.mjs) is true; docs/LEGAL_PAGES.md says how to publish them.
import { Panel, TableScroll } from '../components/ui.jsx'
import { DETAILS, BROWSER_ITEMS, SERVER_RECORDS, RECIPIENTS, LEGAL_UPDATED, missingDetails } from '../../shared/legal.mjs'
import { LEGAL_PUBLISHED } from '../../shared/pages.mjs'
import { fmtDateLong } from '../lib/format.js'
import './legal.css'

/** @typedef {{ go?: (path: string) => void }} PageProps */

/** A detail only the owner or lawyer can give, or a marked gap. @param {{ id: import('../../shared/legal.mjs').DetailId }} props */
export function Detail({ id }) {
  const d = DETAILS[id]
  return d.value ? <>{d.value}</> : <mark className="legal-gap">[{d.who === 'lawyer' ? 'Lawyer' : 'Owner'} to add: {d.ask}]</mark>
}

/** @param {PageProps['go']} go */
const linker = (go) => (/** @type {string} */ path, /** @type {string} */ text) => (
  <a href={path} onClick={go && ((e) => { e.preventDefault(); go(path) })}>{text}</a>
)

/** @param {{ children: import('react').ReactNode }} props */
function LegalPage({ children }) {
  return (
    <div className="page legal">
      {!LEGAL_PUBLISHED && (
        <p className="legal-draft" role="note">
          <strong>Draft, not legal advice.</strong> Only administrators can see this page. {missingDetails().length} details are still missing across the legal pages, and a lawyer must approve the text before it is published.
        </p>
      )}
      <p className="muted">Last changed {fmtDateLong(LEGAL_UPDATED)}.</p>
      {children}
    </div>
  )
}

function Contact() {
  return (
    <Panel title="Who we are and how to reach us">
      <ul className="prose-list">
        <li>BetPredict is run by <Detail id="operator" />, at <Detail id="address" />.</li>
        <li>Questions and requests: <Detail id="email" />.</li>
        <li>Information officer: <Detail id="officer" />.</li>
      </ul>
    </Panel>
  )
}

/** What we keep about people: the privacy page and the PAIA manual. */
function RecordsTable() {
  return (
    <TableScroll className="table-scroll">
      <table className="data-table legal-table">
        <caption className="sr-only">Information kept on our servers</caption>
        <thead><tr><th scope="col">What</th><th scope="col">Why</th><th scope="col">Until</th></tr></thead>
        <tbody>
          {SERVER_RECORDS.map((r) => (
            <tr key={r.what}>
              <td>{r.what}</td>
              <td data-label="Why">{r.why}</td>
              <td data-label="Until">{r.until}{r.until && r.detail ? '; ' : ''}{r.detail && <Detail id={r.detail} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  )
}

/** Who receives it: the same two pages. */
function RecipientsTable() {
  return (
    <TableScroll className="table-scroll">
      <table className="data-table legal-table">
        <caption className="sr-only">Companies that handle information for us</caption>
        <thead><tr><th scope="col">Company</th><th scope="col">What it handles</th><th scope="col">Where</th></tr></thead>
        <tbody>
          {RECIPIENTS.map((r) => (
            <tr key={r.who}><td>{r.who}</td><td data-label="Handles">{r.what}</td><td data-label="Where">{r.where}</td></tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  )
}

/** @param {PageProps} props */
export function Privacy({ go }) {
  const link = linker(go)
  return (
    <LegalPage>
      <Panel title="In short">
        <ul className="prose-list">
          <li>You can read BetPredict without an account.</li>
          <li>We do not sell your information, show advertising or use analytics or tracking tools.</li>
          <li>With an account, we keep what you save, so that we can show it to you again.</li>
          <li>You can download or delete what we hold about your account yourself.</li>
        </ul>
      </Panel>

      <Contact />

      <Panel title="What we keep and why" meta="We get this from you or your browser, never from other companies.">
        <RecordsTable />
        <ul className="prose-list">
          <li>An email address and a password are needed for an account. Without them we cannot open one, and everything else is optional.</li>
          <li>Our legal ground for this: <Detail id="basis" />.</li>
          <li>What stays in your own browser is listed on {link('/cookies', 'Cookies and browser storage')}.</li>
        </ul>
      </Panel>

      <Panel title="Who else handles it">
        <RecipientsTable />
        <ul className="prose-list">
          <li>Your information therefore leaves South Africa. Our legal ground for that: <Detail id="transfer" />.</li>
          <li>What the assistant&apos;s AI companies may do with your questions: <Detail id="aiTerms" />. Do not type personal details into the assistant.</li>
          <li>The sources we get predictions, odds and results from receive nothing about you.</li>
        </ul>
      </Panel>

      <Panel title="Your rights">
        <ul className="prose-list">
          <li><strong>See it.</strong> Open your account settings from the account menu and choose &ldquo;Download my data&rdquo;. Your password is needed.</li>
          <li><strong>Correct it.</strong> You can change your email address in your account settings, edit your saved accumulators, and change your own calls until the match starts.</li>
          <li><strong>Delete it.</strong> You can delete your account in your account settings. It goes at once, except a break that is still running and what is in logs and older backups.</li>
          <li><strong>Object.</strong> You can write to us to object to how we use your information, or if you cannot sign in.</li>
          <li><strong>Complain.</strong> You can complain to South Africa&apos;s <a href="https://inforegulator.org.za/" target="_blank" rel="noreferrer">Information Regulator</a>.</li>
        </ul>
      </Panel>

      <Panel title="Keeping it safe">
        <ul className="prose-list">
          <li>The connection to BetPredict is encrypted, passwords are stored only as hashes, and you can turn on two-step sign-in.</li>
          <li>If someone gets hold of your information who should not have, we will tell you and the Information Regulator.</li>
          <li>BetPredict is for people aged 18 or older. We do not knowingly keep information about anyone younger.</li>
        </ul>
      </Panel>
    </LegalPage>
  )
}

/** @param {PageProps} props */
export function Terms({ go }) {
  const link = linker(go)
  return (
    <LegalPage>
      <Panel title="What BetPredict is">
        <ul className="prose-list">
          <li>BetPredict collects sports predictions, odds and results, compares them and shows how they turned out.</li>
          <li>It is not a bookmaker. It takes no bets and holds no money.</li>
          <li>It is free to use at the moment.</li>
        </ul>
      </Panel>

      <Contact />

      <Panel title="Who may use it">
        <ul className="prose-list">
          <li>You must be 18 or older, or older still if the gambling age where you live is higher.</li>
          <li>BetPredict is offered in: <Detail id="countries" />.</li>
          <li>You must follow the law on betting where you are.</li>
        </ul>
      </Panel>

      <Panel title="Predictions are opinions">
        <ul className="prose-list">
          <li>We cannot promise any result. Most accumulators lose, and a good record in the past does not mean one in the future.</li>
          <li>Nothing here is financial advice or a suggestion to bet. What you do with it is your own decision and your own risk.</li>
          <li>Predictions, odds, kick-off times and results come from others and can be wrong, late or missing. Check the odds and rules with your bookmaker.</li>
          <li>{link('/how-we-grade', 'How we grade')} says how we mark picks. Your bookmaker&apos;s rules decide your bet, not our marks.</li>
          <li>The assistant&apos;s answers and the texts marked &ldquo;AI summary&rdquo; are written by a computer and are not checked by a person. They can be wrong.</li>
        </ul>
      </Panel>

      <Panel title="Your account">
        <ul className="prose-list">
          <li>Give an email address that is yours, and keep your password to yourself.</li>
          <li>You can delete your account at any time. We delete accounts that nobody uses; {link('/privacy', 'Privacy')} says when.</li>
          <li>We may close an account that breaks these terms or puts others at risk.</li>
          <li>A break you start cannot be ended early, not even by deleting your account. See {link('/responsible-gambling', 'Responsible gambling')}.</li>
        </ul>
      </Panel>

      <Panel title="Fair use">
        <ul className="prose-list">
          <li>Use BetPredict for yourself. Do not copy it in bulk, resell it or read it with automated tools.</li>
          <li>Do not try to break in, overload it or get around its limits.</li>
          <li>The predictions, odds and results belong to the sources named on {link('/sources', 'Data sources')}.</li>
        </ul>
      </Panel>

      <Panel title="The legal part">
        <ul className="prose-list">
          <li>BetPredict can change, stop working or close. We do not promise it will always be available.</li>
          <li>Our responsibility: <Detail id="liability" />.</li>
          <li>Law and disputes: <Detail id="law" />.</li>
          <li>You accept these terms when you create an account. We may change them; the date at the top shows when they last changed. If a change affects you, we ask you to accept them again.</li>
          <li>Approved by: <Detail id="approval" />.</li>
        </ul>
      </Panel>
    </LegalPage>
  )
}

/** @param {PageProps} props */
export function Cookies({ go }) {
  const link = linker(go)
  const kinds = /** @type {const} */ ([['cookie', 'Cookies', 'Sent back to BetPredict with each request.'], ['storage', 'Browser storage', 'Stays in your browser and is not sent by itself.']])
  return (
    <LegalPage>
      <Panel title="In short">
        <ul className="prose-list">
          <li>BetPredict uses cookies and browser storage only to make its own features work.</li>
          <li>None of it is for advertising or for following you, and no other company sets any.</li>
          <li>That is why you see no cookie pop-up.</li>
        </ul>
      </Panel>
      {kinds.map(([kind, title, meta]) => (
        <Panel key={kind} title={title} meta={meta}>
          <TableScroll className="table-scroll">
            <table className="data-table legal-table">
              <caption className="sr-only">{title}</caption>
              <thead><tr><th scope="col">Name</th><th scope="col">Set when</th><th scope="col">What for</th><th scope="col">Until</th></tr></thead>
              <tbody>
                {BROWSER_ITEMS.filter((i) => i.kind === kind).map((i) => (
                  <tr key={i.name}><td><code>{i.name}</code></td><td data-label="Set when">{i.when}</td><td data-label="What for">{i.why}</td><td data-label="Until">{i.until}</td></tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          {kind === 'storage' && <p className="dash-note">A name that ends in * is followed by your account number.</p>}
        </Panel>
      ))}
      <Panel title="Your choices">
        <ul className="prose-list">
          <li>You can delete all of this in your browser&apos;s settings, under site data. You are then signed out, and anything saved only in this browser is lost.</li>
          <li>If you block cookies you can still read BetPredict, but you cannot sign in.</li>
          <li>What we keep on our own servers is on {link('/privacy', 'Privacy')}.</li>
        </ul>
      </Panel>
    </LegalPage>
  )
}

const REGULATOR = 'https://inforegulator.org.za'
/** @param {{ path: string, children: import('react').ReactNode }} props */
const Official = ({ path, children }) => <a href={REGULATOR + path} target="_blank" rel="noreferrer">{children}</a>

/**
 * The manual PAIA section 51 asks of a private body. It follows the Information Regulator's template
 * for private bodies (its parts 2 to 10); docs/LEGAL_PAGES.md says where each rule and fee was read.
 * @param {PageProps} props
 */
export function Paia({ go }) {
  const link = linker(go)
  return (
    <LegalPage>
      <Panel title="What this is">
        <ul className="prose-list">
          <li>This is our manual under section 51 of South Africa&apos;s Promotion of Access to Information Act 2 of 2000 (PAIA).</li>
          <li>It says which records we hold, which you can see without asking, and how to ask for the others.</li>
          <li>It also says how we handle personal information under the Protection of Personal Information Act 4 of 2013 (POPIA).</li>
        </ul>
      </Panel>

      <Panel title="Who to contact">
        <ul className="prose-list">
          <li>Private body: <Detail id="operator" />.</li>
          <li>Information officer: <Detail id="officer" />.</li>
          <li>Email: <Detail id="email" />.</li>
          <li>Phone: <Detail id="phone" />.</li>
          <li>Physical address: <Detail id="address" />.</li>
          <li>Postal address: <Detail id="postal" />.</li>
        </ul>
      </Panel>

      <Panel title="The Regulator's guide to PAIA">
        <ul className="prose-list">
          <li>The Information Regulator publishes a guide to using PAIA, <Official path="/paia-guidelines/">free on its website</Official> in South Africa&apos;s official languages.</li>
          <li>You can also ask our information officer for it, or read it at our physical address in office hours, in <Detail id="guideLanguages" />.</li>
        </ul>
      </Panel>

      <Panel title="What you can see without asking">
        <ul className="prose-list">
          <li>Predictions and matches: {link('/predictions', 'Predictions')}.</li>
          <li>Past predictions and how they did: {link('/results', 'Results & history')} and {link('/analytics', 'Performance')}.</li>
          <li>How we decide whether a prediction was right: {link('/how-we-grade', 'How we grade')}.</li>
          <li>Where our information comes from: {link('/sources', 'Data sources')}.</li>
          <li>Our policies: {link('/privacy', 'Privacy')}, {link('/terms', 'Terms of use')}, {link('/cookies', 'Cookies and browser storage')} and this manual.</li>
          <li>What your own account holds: choose &ldquo;Download my data&rdquo; in your account settings. It is free and needs no form.</li>
        </ul>
      </Panel>

      <Panel title="Records available under other laws">
        <p><Detail id="otherLaws" /></p>
      </Panel>

      <Panel title="What records we hold">
        <ul className="prose-list">
          <li><strong>Accounts and visitors:</strong> the records listed under Personal information below.</li>
          <li><strong>Predictions:</strong> matches, predictions, odds, results, accumulators we post and their summaries.</li>
          <li><strong>Running the service:</strong> settings, records of updates and checks, and counts of how often the assistant&apos;s tools are used.</li>
          <li><strong>The business:</strong> <Detail id="ownRecords" />.</li>
        </ul>
        <p className="dash-note">A record being listed does not mean that every request for it is granted.</p>
      </Panel>

      <Panel title="Personal information">
        <p>It is about people who visit the site, people with an account, and our administrators. We use it only for the reasons given here.</p>
        <RecordsTable />
        <p>These companies receive it, and some of it leaves South Africa:</p>
        <RecipientsTable />
        <p>How we protect it:</p>
        <ul className="prose-list">
          <li>The connection to the site is encrypted, and passwords are stored only as hashes.</li>
          <li>People can turn on two-step sign-in, and repeated wrong passwords and codes are limited.</li>
          <li>Only administrators can see the list of accounts, and what they change is recorded.</li>
          <li>There is a backup every day.</li>
        </ul>
      </Panel>

      <Panel title="How to ask for a record">
        <ol className="prose-list">
          <li>Fill in <Official path="/paia-forms/">Form 2</Official>, from the Information Regulator. Say which record you want, which right you need it for and why.</li>
          <li>Send it to our information officer at the email or an address above. If you ask for someone else, add proof that you may.</li>
          <li>We may ask for the request fee of R140 first. If we grant the request, copying (R2 a page) and long searches can cost more; the Regulator lists <Official path="/paia-fees-structure-2/">all fees for private bodies</Official>.</li>
          <li>We answer within 30 days. We can extend that once, by at most 30 days, and tell you why.</li>
        </ol>
        <p>We can refuse a request only for a reason that PAIA gives, such as protecting someone else&apos;s privacy.</p>
      </Panel>

      <Panel title="If you disagree with our answer">
        <ul className="prose-list">
          <li>You can complain to the Information Regulator on Form 5 within 180 days: PAIAComplaints@inforegulator.org.za, or 010 023 5200.</li>
          <li>You can apply to a court within 180 days.</li>
          <li>PAIA has no internal appeal against a private body, so you need not appeal to us first.</li>
        </ul>
      </Panel>

      <Panel title="Getting this manual">
        <ul className="prose-list">
          <li>It is on this page, and at our physical address to read in office hours.</li>
          <li>Ask us for a paper copy; we may charge the fee for each page. We give it to the Information Regulator when asked.</li>
          <li>We update it when what we keep or who receives it changes. The date at the top shows when it last changed.</li>
          <li>Issued by the information officer: <Detail id="officer" />.</li>
        </ul>
      </Panel>
    </LegalPage>
  )
}

/** The legal page at `path`. @param {PageProps & { path?: string }} props */
export default function Legal({ path, go }) {
  return path === '/terms' ? <Terms go={go} /> : path === '/cookies' ? <Cookies go={go} /> : path === '/paia' ? <Paia go={go} /> : <Privacy go={go} />
}

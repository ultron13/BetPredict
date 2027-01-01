// Responsible gambling: what BetPredict is and is not, warning signs, tools, and where
// to get free help (backlog B3). Organisations are listed with their own websites so
// readers can confirm current numbers there.
import { useState } from 'react'
import { CirclePause, Phone } from 'lucide-react'
import { Panel, TableScroll, ICON } from '../components/ui.jsx'
import { AuthDialog, TakeABreakDialog } from '../components/AccountMenu.jsx'
import { fmtUntil, useBreakFocus } from '../components/SelfExclusion.jsx'
import { useAuth } from '../hooks/useAuth.js'
import { activeExclusion } from '../../shared/self-exclusion.mjs'
import './support.css'

const ext = { target: '_blank', rel: 'noreferrer noopener' }

/** `tel` is `phone` as digits, for the call link. @type {Array<{ region: string, name: string, what: string, url: string, phone?: string, tel?: string }>} */
export const HELP = [
  { region: 'Anywhere', name: 'Gambling Therapy', what: 'Free online support and live chat in several languages', url: 'https://www.gamblingtherapy.org' },
  { region: 'Anywhere', name: 'Gamblers Anonymous', what: 'Peer support meetings worldwide', url: 'https://www.gamblersanonymous.org' },
  { region: 'South Africa', name: 'National Responsible Gambling Programme', what: 'Free, confidential counselling', phone: '0800 006 008', tel: '0800006008', url: 'https://responsiblegambling.org.za' },
  { region: 'United Kingdom', name: 'National Gambling Helpline (GamCare)', what: 'Free, 24/7', phone: '0808 8020 133', tel: '08088020133', url: 'https://www.gamcare.org.uk' },
  { region: 'United Kingdom', name: 'GAMSTOP', what: 'Self-exclusion from UK-licensed gambling sites', url: 'https://www.gamstop.co.uk' },
  { region: 'United States', name: 'National Problem Gambling Helpline', what: 'Free, 24/7', phone: '1-800-GAMBLER', tel: '18004262537', url: 'https://www.ncpgambling.org' },
  { region: 'Australia', name: 'Gambling Help Online', what: 'Free, 24/7', phone: '1800 858 858', tel: '1800858858', url: 'https://www.gamblinghelponline.org.au' },
]

/**
 * BetPredict's own break (RG-2, 2026-12-22): the page named only the bookmakers' tools. Left out
 * where there are no accounts (static hosting); its room is kept while the account loads.
 */
function OwnBreak() {
  const auth = useAuth()
  const [open, setOpen] = useState(/** @type {'break' | 'sign-in' | null} */ (null))
  const until = useBreakFocus()
  if (auth?.unreachable) {
    return (
      <p className="dash-note" role="status">
        <strong>A break from BetPredict.</strong> It needs an account, and it cannot be started just now: accounts could not be reached.{' '}
        <button type="button" className="btn" onClick={auth.recheck}>Try again</button>
      </p>
    )
  }
  if (!auth || (auth.status === 'ready' && !auth.available)) return null
  const running = activeExclusion(auth.user)
  const close = () => setOpen(null)
  return (
    <>
      <p className="dash-note">
        <strong>A break from BetPredict.</strong> Close predictions, statistics, accumulators and the assistant to your account, and on
        this browser, for between 24 hours and a year. It cannot be ended early, and it does not block your bookmaker.
      </p>
      {running && <p ref={until} tabIndex={-1} className="dash-note">Your break runs until <strong>{fmtUntil(running)}</strong>.</p>}
      <button type="button" className="btn" disabled={auth.status !== 'ready'} onClick={() => setOpen(auth.user ? 'break' : 'sign-in')}>
        <CirclePause {...ICON} /> {running ? 'Make my break longer' : auth.user || auth.status !== 'ready' ? 'Take a break' : 'Sign in to take a break'}
      </button>
      {open === 'break' && <TakeABreakDialog onClose={close} />}
      {open === 'sign-in' && <AuthDialog onClose={close} />}
    </>
  )
}

export default function ResponsibleGambling() {
  return (
    <div className="page page--rg">
      <Panel title="Free, confidential help" id="rg-4">
        <TableScroll className="table-scroll">
          <table className="data-table help-table">
            <caption className="sr-only">Support organisations by region</caption>
            <thead><tr><th scope="col">Where</th><th scope="col">Organisation</th><th scope="col">What they offer</th></tr></thead>
            <tbody>
              {HELP.map((h) => (
                <tr key={h.name}>
                  <td>{h.region}</td>
                  <th scope="row"><a href={h.url} {...ext}>{h.name}</a></th>
                  <td>
                    {h.what}
                    {h.phone && <a className="help-phone" href={`tel:${h.tel}`}><Phone size={14} aria-hidden="true" /> Call {h.phone}</a>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScroll>
        <p className="dash-note">Numbers and services can change; each organisation's website has the current details. If you are in immediate danger, call your local emergency number.</p>
      </Panel>

      <Panel title="What BetPredict is, and is not" id="rg-1">
        <div className="prose">
          <p>
            BetPredict collects predictions from public sources, compares them with bookmaker prices and estimates how likely
            each outcome is. It is an analytics tool. It does not take bets, and nothing on it is a guarantee: even a selection
            estimated at 80% loses one time in five, and an accumulator loses if any one selection loses.
          </p>
          <p>
            Bookmakers build a margin into every price, and it compounds with every selection of an accumulator, so over time the
            odds favour the bookmaker. Treat any money you stake as the cost of entertainment, not as a way to earn.
          </p>
          <p>You must be 18 or older, or the legal gambling age where you live if that is higher, to use BetPredict.</p>
        </div>
      </Panel>

      <Panel title="Keeping it under control" id="rg-2">
        <ul className="prose-list">
          <li>Decide on a budget before you start, and stop when it is spent.</li>
          <li>In the Bet tracker you can set your own monthly limit and see the stakes you track against it. It is a reminder, not a block.</li>
          <li>Never chase losses: a bigger stake to win it back usually makes the loss bigger.</li>
          <li>Set deposit, loss and time limits with your bookmaker; licensed bookmakers must offer them.</li>
          <li>Take breaks, and don't bet when you are upset, under pressure or have been drinking.</li>
          <li>Self-exclusion blocks your accounts for a period you choose. Ask your bookmaker, or use a national scheme where one exists.</li>
        </ul>
        <OwnBreak />
      </Panel>

      <Panel title="Signs it may be a problem" id="rg-3">
        <ul className="prose-list">
          <li>Spending more money or time than you meant to, or than you can afford.</li>
          <li>Borrowing, selling things or missing bills to gamble.</li>
          <li>Feeling anxious, irritable or low about gambling, or hiding it from people close to you.</li>
          <li>Needing to bet more to get the same excitement.</li>
        </ul>
        <p className="dash-note">If any of these sound familiar, talking to someone helps. The services at the top of this page are free and confidential.</p>
      </Panel>
    </div>
  )
}

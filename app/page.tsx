import Link from 'next/link'

export default function Page() {
  return (
    <main>
      <h1>VCT player lookup</h1>
      <ul>
        <li><Link href="/operator">Players who used the Operator</Link></li>
        <li><Link href="/fade">Players who played Fade</Link></li>
      </ul>
    </main>
  )
}

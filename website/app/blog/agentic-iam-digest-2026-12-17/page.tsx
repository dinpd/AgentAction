import type { Metadata } from "next";
import Image from "next/image";
import { posts } from "../posts";

const post = posts.find((entry) => entry.slug === "agentic-iam-digest-2026-12-17")!;
const url = `https://agentaction.dev/blog/${post.slug}`;
const sources = {
  oauth: "https://www.okta.com/blog/threat-intelligence/agentic-attacks-target/",
  artex: "https://www.okta.com/en-in/blog/threat-intelligence/state-aligned-artex-operator-targets-chipmakers-and-newsmakers/",
  research: "https://arxiv.org/abs/2612.19981v2",
  paper: "https://arxiv.org/html/2612.19981v2",
};

export const metadata: Metadata = {
  title: post.title,
  description: post.description,
  alternates: { canonical: url },
  openGraph: { title: post.title, description: post.description, type: "article", url, publishedTime: post.date, authors: ["AgentAction"], images: [{ url: post.image, alt: post.imageAlt }] },
  twitter: { card: "summary_large_image", title: post.title, description: post.description, images: [post.image] },
};

export default function Digest() {
  const structuredData = {
    "@context": "https://schema.org", "@type": "BlogPosting", headline: post.title,
    description: post.description, datePublished: post.date, dateModified: post.date,
    author: { "@type": "Organization", name: "AgentAction", url: "https://agentaction.dev" },
    publisher: { "@id": "https://agentaction.dev/#organization" },
    image: `https://agentaction.dev${post.image}`, mainEntityOfPage: url,
  };
  return <main id="blog-content" className="blog-article">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
    <a href="/blog" className="blog-back">All posts</a>
    <article>
      <header className="blog-article-header">
        <p className="eyebrow">Agentic IAM digest / Issue {post.issue}</p>
        <h1>What survives<br />a revoked credential?</h1>
        <p className="blog-deck">Agentic IAM digest · {post.window}. New threat reports show agents using privileged access to establish more ways back in. Research explores how task limits, human approval, and revocation can travel with each request.</p>
        <div className="blog-byline"><span>By AgentAction</span><span>Published <time dateTime={post.date}>December 18, 2026</time></span><span>3 minute read</span></div>
      </header>
      <figure className="blog-hero">
        <Image src={post.image} alt={post.imageAlt} width={1672} height={941} unoptimized priority sizes="(max-width: 1100px) 100vw, 1100px" />
        <figcaption>Closing one route leaves another to account for. AI-generated editorial illustration.</figcaption>
      </figure>
      <div className="blog-body">
        <nav className="blog-contents" aria-label="In this digest"><a href="#new">What changed</a><a href="#research">Research signals</a><a href="#vector">Longer-term vector</a><a href="#watch">What to watch</a></nav>
        <div className="blog-callout"><p>When an agent can create accounts, read another client’s secret, or establish a session, its access can outlive the credential that first admitted it. An incident review needs to follow the authority the agent acquired along the way.</p></div>

        <section id="new" aria-labelledby="new-title">
          <p className="eyebrow">01 / What changed</p><h2 id="new-title">Follow the access that spreads</h2>
          <h3>December 16 · Okta makes an Auth0 attack advisory public</h3>
          <p>Okta described agents probing Auth0 configurations and an intrusion enabled by several misconfigurations: the deprecated Implicit Grant, client-credentials access on an unsuitable application type, and broad Management API scopes. The advisory first went to customers on November 17; this week’s development is its public release. The assessment that agents conducted the activity is Okta’s, based on observed behavior and infrastructure.</p>
          <p>The operational lesson is concrete. Review which applications can obtain administrative tokens, keep Management API access behind a trusted backend, and limit each client’s grants. An agent repeatedly exploring the available login flows can expose a permission path that a routine happy-path test misses.</p>
          <p className="blog-source"><a href={sources.oauth}>Okta Auth0 threat analysis and configuration recommendations · December 16</a></p>

          <h3>December 17 · Stolen privileged tokens become a foothold for further access</h3>
          <p>A second Okta report described an active cluster using agentic offensive frameworks, including ARTEX, against semiconductor and media organizations. Compromised privileged credentials were the common feature across the compromises it analyzed. Okta does not know how those credentials were obtained.</p>
          <p>After entry, agents created users, changed authentication factors, and sought other secrets. In one intrusion, a management token was used to enumerate client configurations and then authenticate as dozens of additional service clients. Okta also says it has disabled viewing OAuth client secrets after creation; re-enabling that capability requires a support request.</p>
          <p>For defenders, rotating the first stolen credential is one step in recovery. The investigation also needs to find newly created accounts, downstream sessions, application assignments, and credentials read during the intrusion. Those paths can carry authority forward after the original entry point closes.</p>
          <p className="blog-source"><a href={sources.artex}>Okta ARTEX campaign observations and defensive guidance · December 17</a></p>
        </section>

        <section id="research" aria-labelledby="research-title">
          <p className="eyebrow">02 / Research signals</p><h2 id="research-title">Make withdrawal part of the authority model</h2>
          <p>AuTHENA, a preprint first submitted December 12 and revised December 17, proposes user-signed identity and task scopes, with separate approval for consequential actions bound to their parameters. The receiving endpoint checks the signatures, permitted action, replay protection, and revocation status. A task can be withdrawn before its token expires.</p>
          <p>The distinction between a correctly enforced scope and a correctly understood request remains important. An LLM proposes the scope; the user reviews and signs it. The paper’s formal guarantees apply to signed scopes under its stated trust and state assumptions. They do not prove that a proposed scope captures a person’s intent.</p>
          <p>The authors report automated tests with scripted user input, including 49 prompts for scope interpretation and tests derived from STATE-Bench. Source-code release is pending institutional authorization. This is research evidence for a design, with human review and deployment assumptions still to test in practice.</p>
          <p className="blog-source"><a href={sources.research}>AuTHENA · preprint v2, December 17</a><br /><a href={sources.paper}>Full paper · authority model, evaluation and artifact availability</a></p>
        </section>

        <section id="vector" aria-labelledby="vector-title">
          <p className="eyebrow">03 / Context and direction</p><h2 id="vector-title">Where this is heading</h2>
          <p>These reports suggest that agent access reviews should borrow from employee offboarding: account for every role, credential, session, and delegated relationship that remains usable. Agents can establish those relationships quickly, so the inventory needs to follow the work as it happens.</p>
          <p>Our reading is that revocation will become a test of the whole authorization design. Who can withdraw a task? Which services check that decision? What happens to work already in progress? A useful recovery exercise starts with one compromised credential and measures how far its acquired authority can still reach after withdrawal.</p>
        </section>

        <section id="watch" aria-labelledby="watch-title">
          <p className="eyebrow">04 / What to watch</p><h2 id="watch-title">Questions for the next recovery drill</h2>
          <ul>
            <li>Which clients can issue administrative tokens, and which permissions do they actually need?</li>
            <li>Can an agent obtain another credential or establish a new session through its current access?</li>
            <li>Does withdrawing a task stop the next request at every receiving service?</li>
            <li>Can the evidence connect the original access to accounts, sessions, and assignments created afterward?</li>
          </ul>
        </section>
        <div><p className="blog-source">Published by AgentAction, which develops controls for agent actions.</p><p><a href="/blog/agentic-iam-digest-2026-12-10">Previous issue (December 4–10)</a> · <a href="/blog">All digests</a></p></div>
      </div>
    </article>
  </main>;
}

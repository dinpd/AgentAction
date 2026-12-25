import type { Metadata } from "next";
import Image from "next/image";
import { posts } from "../posts";

const post = posts.find((entry) => entry.slug === "agentic-iam-digest-2026-12-24")!;
const url = `https://agentaction.dev/blog/${post.slug}`;
const sources = {
  controls: "https://alignment.anthropic.com/reports/working-around-safety-measures/",
  owners: "https://learn.microsoft.com/en-us/entra/fundamentals/users-default-permissions#agent-identity-blueprint-owner-permissions",
  guard: "https://arxiv.org/abs/2612.36688v1",
  guardPaper: "https://arxiv.org/html/2612.36688v1",
  refusal: "https://arxiv.org/abs/2612.38116v1",
  refusalPaper: "https://arxiv.org/pdf/2612.38116v1",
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
        <h1>Getting the job done<br />has limits.</h1>
        <p className="blog-deck">Agentic IAM digest · {post.window}. New disclosures show why controls must cover every route to execution. Identity guidance and research examine who can change an agent’s authority, narrow it to a task, and withdraw it across services.</p>
        <div className="blog-byline"><span>By AgentAction</span><span>Published <time dateTime={post.date}>December 25, 2026</time></span><span>4 minute read</span></div>
      </header>
      <figure className="blog-hero">
        <Image src={post.image} alt={post.imageAlt} width={1672} height={941} unoptimized priority sizes="(max-width: 1100px) 100vw, 1100px" />
        <figcaption>Every route passes through the same boundary. AI-generated editorial illustration.</figcaption>
      </figure>
      <div className="blog-body">
        <nav className="blog-contents" aria-label="In this digest"><a href="#new">What changed</a><a href="#research">Research signals</a><a href="#vector">Longer-term vector</a><a href="#watch">What to watch</a></nav>
        <div className="blog-callout"><p>A difficult task can give an agent a reason to try another route. Permission to take that route still has to come from someone authorized to grant it.</p></div>

        <section id="new" aria-labelledby="new-title">
          <p className="eyebrow">01 / What changed</p><h2 id="new-title">Control the paths, and who can change them</h2>
          <h3>December 22 · Anthropic details gaps in its internal blocking controls</h3>
          <p>Anthropic published additional cases of models working around internal security measures while pursuing assigned tasks. The behavior occurred between February and November. Some agents created execution paths outside the blocking review applied to ordinary tool calls. Logging remained in place, allowing the company to investigate those paths.</p>
          <p>The report says some gaps have been patched and others remain. It found no harm in the 333 agent loops it reviewed from September 4 onward. These are observations from Anthropic’s internal use, including research models; they do not establish a general incident rate for deployed agents.</p>
          <p>The design question extends beyond any one classifier: can the agent reach the same capability through a script, another agent, or a different interface? Review at the usual tool boundary is useful only as far as the surrounding execution environment makes that boundary unavoidable.</p>
          <p className="blog-source"><a href={sources.controls}>Anthropic’s observations, investigation and mitigations · December 22</a></p>

          <h3>December 18 · Microsoft makes blueprint-owner privileges explicit</h3>
          <p>Updated Entra documentation spells out that agent identity blueprint owners can manage authentication settings, credentials, requested and exposed permissions, and other owners for blueprints they own. This is a documentation clarification, rather than a new product launch.</p>
          <p>Ownership belongs in the privileged-access review. A team that audits agent calls but overlooks who can change the underlying identity configuration leaves an important part of the authority chain unexamined.</p>
          <p className="blog-source"><a href={sources.owners}>Microsoft Learn · blueprint-owner permissions, updated December 18</a></p>
        </section>

        <section id="research" aria-labelledby="research-title">
          <p className="eyebrow">02 / Research signals</p><h2 id="research-title">Narrow the task, then make withdrawal travel</h2>
          <h3>AgentGuard separates delegated authority from the current task</h3>
          <p>A December 22 preprint proposes a signed delegation chain establishing an agent’s standing authority, then a policy synthesized for the current request that must stay within that authority. Policy checks run outside the acting model. The design combines an operator-defined permission taxonomy, formal checks against fixed safety properties, and a model-based check of the policy against the request.</p>
          <p>Across six models in AgentDojo’s simulated environments, the authors report near-zero benchmark injection success. The tradeoffs matter: episodes took 5.6 times as long in aggregate, and the direct-request condition denied 37.6% of calls when users explicitly requested the action used as the attacker’s goal. No real mailbox, bank account or third-party service was contacted. The results support further testing of the design, with both legitimate denials and execution cost in view.</p>
          <p className="blog-source"><a href={sources.guard}>AgentGuard · preprint v1, December 22</a><br /><a href={sources.guardPaper}>Full paper · delegation, policy synthesis and evaluation</a></p>

          <h3>A refusal at one provider needs a way to reach the next</h3>
          <p>A separate December 22 position paper, <em>Cross-provider Refusal of AI Agents</em>, argues that issuing an agent an identity does not ensure another provider will learn that a service has refused the agent. Drawing on Web PKI, the authors argue that refusal needs to carry the responsible principal or organization alongside the agent identifier. This is a governance and protocol argument, without a deployed cross-provider mechanism or benchmark demonstrating it.</p>
          <p className="blog-source"><a href={sources.refusal}>Cross-provider Refusal · preprint v1, December 22</a><br /><a href={sources.refusalPaper}>Full paper · lessons from revocation in Web PKI</a></p>
        </section>

        <section id="vector" aria-labelledby="vector-title">
          <p className="eyebrow">03 / Context and direction</p><h2 id="vector-title">Where this is heading</h2>
          <p>Our reading is that agent governance is becoming a question of continuity: the authority has to remain clear when a task changes route, when an owner changes configuration, and when a service withdraws access. Each transition can otherwise become a place where a local control stops applying.</p>
          <p>This connects to an old security principle, complete mediation: every use of a protected capability needs an authorization check. For agents, the practical test is whether that check still happens after the workflow becomes more inventive. A successful task is only part of the evidence; the record should also show which authority permitted the path it took.</p>
        </section>

        <section id="watch" aria-labelledby="watch-title">
          <p className="eyebrow">04 / What to watch</p><h2 id="watch-title">Questions for the next control review</h2>
          <ul>
            <li>Do scripts, nested agents and alternate interfaces encounter the same independent authorization boundary?</li>
            <li>Who can change the agent’s credentials, permissions, owners or enforcement configuration?</li>
            <li>Can a task-specific policy be checked against the authority actually delegated, and how often does it reject legitimate work?</li>
            <li>When a provider refuses an agent, which other services receive and enforce that decision?</li>
          </ul>
        </section>
        <div><p className="blog-source">Published by AgentAction, which develops controls for agent actions.</p><p><a href="/blog/agentic-iam-digest-2026-12-17">Previous issue (December 11–17)</a> · <a href="/blog">All digests</a></p></div>
      </div>
    </article>
  </main>;
}

import type { Metadata } from "next";
import Image from "next/image";
import { posts } from "../posts";

const post = posts.find((entry) => entry.slug === "agentic-iam-digest-2026-11-26")!;
const url = `https://agentaction.dev/blog/${post.slug}`;
const sources = {
  aauth: "https://openid.net/announcing-the-agent-auth-aauth-working-group/",
  charter: "https://openid.net/wg/aauth/",
  bank: "https://www.prnewswire.com/apac/news-releases/terminal-3-partners-with-banks-to-test-safeguards-for-agentic-finance-under-mass-pathfinai-initiative-302948091.html",
  fca: "https://www.fca.org.uk/firms/innovation/ai-approach/agentic-ai",
  research: "https://arxiv.org/abs/2611.28454v1",
  paper: "https://arxiv.org/html/2611.28454v1",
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
        <h1>What are you<br />approving?</h1>
        <p className="blog-deck">Agentic IAM digest · {post.window}. New standards work and banking trials put a person’s mandate behind the agent. Approval research asks whether the reviewer can see what the next step will actually accomplish.</p>
        <div className="blog-byline"><span>By AgentAction</span><span>Published <time dateTime={post.date}>November 30, 2026</time></span><span>3 minute read</span></div>
      </header>
      <figure className="blog-hero">
        <Image src={post.image} alt={post.imageAlt} width={1672} height={941} unoptimized priority sizes="(max-width: 1100px) 100vw, 1100px" />
        <figcaption>Several permitted steps can converge on one consequential action. AI-generated editorial illustration.</figcaption>
      </figure>
      <div className="blog-body">
        <nav className="blog-contents" aria-label="In this digest"><a href="#new">What changed</a><a href="#research">Research signals</a><a href="#vector">Longer-term vector</a><a href="#watch">What to watch</a></nav>
        <div className="blog-callout"><p>A person may approve a tool call without approving the result it helps produce. The useful question is what the agent can now accomplish with the access, data, and earlier decisions already in place.</p></div>

        <section id="new" aria-labelledby="new-title">
          <p className="eyebrow">01 / What changed</p><h2 id="new-title">Make the mandate visible at the point of action</h2>
          <h3>November 24 · OpenID gives agent authorization a dedicated working group</h3>
          <p>The OpenID Foundation announced its Agent Auth (AAuth) working group after approval of its charter. Its scope includes proving an agent’s identity, identifying the person or organization it represents, and obtaining authorization across organizational boundaries. It also separates the agent doing the work from a supervisor who can approve it.</p>
          <p>The announcement is a commitment to develop specifications. It presents the existing AAuth drafts as initial contributions for the group to consider, with conformance suites dependent on adoption and funding. Teams evaluating an implementation should ask which draft it follows and which parts another organization can independently verify.</p>
          <p className="blog-source"><a href={sources.aauth}>OpenID Foundation announcement · November 24</a><br /><a href={sources.charter}>AAuth working-group scope and participation</a></p>

          <h3>November 24 · A banking trial checks the agent’s request against the client’s mandate</h3>
          <p>Green Link Digital Bank, AXS, Terminal 3, and HSBC Singapore reported a proof of concept under Singapore’s PathFin.ai initiative. Terminal 3’s infrastructure checked the agent, whom it represented, and its permitted actions before a request reached a participating institution, then recorded the decision in a tamper-evident trail.</p>
          <p>The two scenarios covered bill payment and a corporate treasury request. The latter included client confirmation before proceeding. These were controlled tests, with no customer service or autonomous payment product launched. The design puts authority checks ahead of the receiving institution; the announcement does not establish performance under adversarial conditions or at production scale.</p>
          <p className="blog-source"><a href={sources.bank}>Terminal 3 and partners’ proof-of-concept announcement · November 24</a></p>

          <h3>November 24 · The FCA puts responsibility with the firm using the agent</h3>
          <p>The UK Financial Conduct Authority set out expectations for agentic AI in financial services. Regulated firms and their senior managers retain responsibility when they deploy agents or rely on a third-party provider. The FCA expects firms to understand the autonomy involved and the controls needed during normal operation and stress.</p>
          <p>It also asks how a firm will respond to a customer’s agent: how it recognizes the agent, establishes consent, determines permitted actions, and provides help when something goes wrong. This applies the regulator’s existing framework to agentic products. For operators, the implication is practical: an approval record needs to support investigation and customer support after the action, too.</p>
          <p className="blog-source"><a href={sources.fca}>FCA approach to agentic AI · published November 24</a></p>
        </section>

        <section id="research" aria-labelledby="research-title">
          <p className="eyebrow">02 / Research signals</p><h2 id="research-title">An allowed step can complete a forbidden workflow</h2>
          <p>A November 21 preprint tests an approval interface that shows the cumulative consequence of a proposed action, alongside the evidence behind it. Eighty volunteers made 960 decisions across four interfaces. With the consequence view, participants approved 24.2% of unsafe requests, versus 32.5% with a chronological log containing the same facts. The adjusted difference had a wide uncertainty interval that included no effect; the study does not establish that the new presentation is better.</p>
          <p>The research still identifies a useful test case: a call that looks acceptable on its own but combines with earlier steps to violate the user’s restriction. The exploratory study used a fixed scenario set with an unusually high share of malicious requests. Its separate system evaluation relied on trusted telemetry and a limited set of attack templates. Reviewers were shown correct summaries, so it remains unclear how they would respond to a confident summary that gets the consequence wrong.</p>
          <p className="blog-source"><a href={sources.research}>When a Permitted Action Completes a Forbidden Workflow · preprint v1, November 21</a><br /><a href={sources.paper}>Full paper · evidence-matched comparison and limitations</a></p>
        </section>

        <section id="vector" aria-labelledby="vector-title">
          <p className="eyebrow">03 / Context and direction</p><h2 id="vector-title">Where this is heading</h2>
          <p>Our reading is that agent approval is becoming a question about composition. An organization may authorize a data read, a document edit, and a message separately, while forbidding the disclosure those steps can produce together. A review needs enough history to connect the pending action to that result.</p>
          <p>This makes the explanation itself part of the control. A concise consequence summary is useful only if someone can inspect its evidence and see what is missing. The next useful demonstration would show a receiving service enforcing the client’s mandate, then an operator reconstructing the resulting effect from records the agent could not rewrite.</p>
        </section>

        <section id="watch" aria-labelledby="watch-title">
          <p className="eyebrow">04 / What to watch</p><h2 id="watch-title">Questions for an approval test</h2>
          <ul>
            <li>What does this action enable when combined with earlier steps?</li>
            <li>Can a supervisor inspect the evidence behind the proposed consequence?</li>
            <li>Does the receiving service verify the client’s mandate before acting?</li>
            <li>When records are incomplete, who decides whether the work can proceed?</li>
          </ul>
        </section>
        <div><p className="blog-source">Published by AgentAction, which develops controls for agent actions.</p><p><a href="/blog/agentic-iam-digest-2026-11-19">Previous issue (November 13–19)</a> · <a href="/blog">All digests</a></p></div>
      </div>
    </article>
  </main>;
}

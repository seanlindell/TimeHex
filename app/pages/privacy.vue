<template>
	<LegalPage title="Privacy Policy">
		<p>
			This policy explains what the hosted TimeHex service at {{ legalDetails.domain }} collects about you, why, who
			else handles it, how long it is kept, and how to delete it. It covers the website, the API, the TimeHex iOS
			and Android apps, and the TimeHex browser extension. TimeHex is operated by {{ legalDetails.operator }}, which is responsible for your data
			(the "data controller").
		</p>
		<p>
			The short version: we collect what it takes to run your account and store your time tracking, nothing more.
			There is no advertising, no analytics or tracking scripts, and we never sell your data.
		</p>

		<section aria-labelledby="privacy-collect" class="space-y-4">
			<h2 id="privacy-collect">What we collect</h2>
			<ul>
				<li>
					<strong>Account details:</strong> your name, your email address, whether it has been verified, the new
					address you asked to change it to while that change waits for confirmation, and your
					password, which is stored only as a salted hash. If you sign in with Google or Apple, we store the account
					identifier that provider gives us, and when you sign up that way we take your name and email address from
					it. For Apple we also store, encrypted, the token it issues for your sign-in, and use it only to tell
					Apple to end TimeHex's access when you delete your account or unlink Apple. We receive nothing else from
					your Google or Apple account.
				</li>
				<li>
					<strong>Your time-tracking data:</strong> buckets, tags, goals, time entries, the running timer, your
					settings, your dashboard layout, and your time zone along with the dates you changed it.
				</li>
				<li>
					<strong>Import fingerprints:</strong> if you import time entries from Toggl, a fingerprint of each imported
					row, so that importing the same row again adds nothing. A fingerprint is a one-way hash of the row's Toggl
					user, email, client, project, task, description, times and tags; the row cannot be read back from it.
				</li>
				<li>
					<strong>Browser triggers:</strong> if you sync triggers from the browser extension to your account, each
					trigger's name and rule: the website addresses or patterns it watches, its conditions and its actions.
					The extension never sends us the pages you visit; it only acts on your timer, the way you could by hand.
				</li>
				<li>
					<strong>API keys:</strong> the name and permission of each key you create, and of each key the iOS app,
					the Android app or the browser extension creates when you sign in to it. The key itself is stored only as a
					hash. Signing in with Google in the iOS or Android app, or connecting the browser extension, also stores,
					for at most five minutes, a one-time code (as a hash) and the name of the app or browser it is for.
				</li>
				<li>
					<strong>Connected apps:</strong> when you connect an AI assistant or another app to your account, the name it
					gives itself, the addresses it may send you back to, whether it may change your data, and when you connected
					it and it last renewed its access. The codes and tokens that give it access are stored only as hashes.
					Disconnecting it in the settings deletes its tokens.
				</li>
				<li>
					<strong>Subscription details:</strong> if you buy a paid plan, the status of your subscription, the date
					it is paid through, and the customer, checkout and subscription identifiers Paddle assigns. The customer
					and checkout identifiers are stored from the moment you open a checkout. Your card or other
					payment details go to Paddle and never reach us.
				</li>
				<li>
					<strong>Security records:</strong> to stop abuse, we count sign-in, sign-up and similar attempts per IP
					address, per email address and per account, and keep a record of the attempts that exceed our limits,
					including the IP address they came from.
				</li>
			</ul>
		</section>

		<section aria-labelledby="privacy-use" class="space-y-4">
			<h2 id="privacy-use">How we use it</h2>
			<ul>
				<li>To provide the service: store your data, calculate your goals and reports, and show them to you.</li>
				<li>To sign you in and keep your account secure.</li>
				<li>
					To send the emails the service needs: verifying your address, resetting your password, confirming an
					email change (to the new address, with a notice to the old one), confirming an account deletion, and
					notices about these policies or the service.
				</li>
				<li>To manage your subscription, together with Paddle.</li>
			</ul>
			<p>
				We use your data because it is needed to provide the service you signed up for, and, for the security
				records, because we have a legitimate interest in protecting the service and its users. We do not use it
				for advertising or profiling, and we do not send marketing email.
			</p>
		</section>

		<section aria-labelledby="privacy-cookies" class="space-y-4">
			<h2 id="privacy-cookies">Cookies and local storage</h2>
			<p>The website sets these cookies of its own:</p>
			<ul>
				<li>
					<strong>The session cookie:</strong> an encrypted cookie that keeps you signed in. It is set when you sign
					in or sign up, and ends when you sign out or close your browser. It outlasts the browser, for up to a
					year, if you choose "Remember me", and for up to 100 days if you sign in or sign up
					with Google or Apple.
				</li>
				<li>
					<strong>Google and Apple cookies:</strong> when you sign in or sign up with Google or Apple, or link either
					one to your account, a few short-lived cookies hold that attempt for up to ten minutes. They tie the
					provider's answer to your browser and record what you were doing, the account being linked, and the time
					zone for a new account. While you link Apple, one of them also holds the encrypted token described
					above, for up to two minutes.
				</li>
			</ul>
			<p>Your browser also keeps some things for the website until you clear the site's data, even after you sign out:</p>
			<ul>
				<li>
					<strong>Display preferences:</strong> light or dark mode, the shortest entry to show in entry lists, and
					how you sort, display and chart the entry query.
				</li>
				<li>
					<strong>The time zone prompt:</strong> the time zone you were in when you declined to change your saved
					one, so that we do not ask again.
				</li>
				<li>
					<strong>The timer reminder:</strong> for the running timer, when you were last active on the site and how
					long you snoozed the reminder. This is removed when you sign out.
				</li>
			</ul>
			<p>And it keeps these only until you close the tab:</p>
			<ul>
				<li>
					<strong>Your last report and query:</strong> the month you viewed in the month report, and the dates and
					filters of your last entry query, including any words you searched for.
				</li>
				<li>
					<strong>Your place on the site:</strong> how far you had scrolled on the pages you visited. When the
					site reloads itself, also the page you were on and, if the reload is for an update of the site, a copy of
					your sign-in details, such as your name and email address.
				</li>
				<li>
					<strong>Where to return after signing in:</strong> when the browser extension or an app you are connecting
					sends you to sign in, the address of the page that connects it, for up to 15 minutes.
				</li>
			</ul>
			<p>
				The website uses the items in the last two lists to set up its own pages. Unlike cookies, they are not sent to
				us, except where you use one yourself: running a query sends its filters, for example, and ending a timer at
				the suggested time sends that time.
			</p>
			<p>
				Where the sign-up and password reset forms show Cloudflare Turnstile, Cloudflare may set cookies needed for
				its bot check. The checkout page loads Paddle's payment form, and Paddle may set cookies or keep items in
				your browser that it needs to take the payment. None of the cookies or stored items described here are used
				for advertising or tracking.
			</p>
			<p>
				The iOS and Android apps keep their sign-in key on the device — in the device keychain on iOS, and encrypted
				with a key held in the Android Keystore on Android. Both also keep on the device a copy of your running
				timer (with its description), today's goals and score, and your quick-start buckets (for widgets, Live
				Activities, the Android notification and launcher shortcuts), your recently used buckets, your account's
				time zone (and any time zone prompt you declined), clock and day ownership settings, and the address of a
				self-hosted server if you chose one.
			</p>
			<p>
				The browser extension keeps, in your browser's extension storage, the address of your TimeHex server, its
				sign-in key, its settings, the triggers you keep in that browser only, a copy of your synced triggers, and a
				short-lived copy of your running timer, buckets, tags, clock setting and today's goals so triggers can decide
				quickly. It also keeps when each trigger last ran, the sites you chose to continue to from its pause page (for the minutes
				you chose), a list of the last 30 things your triggers did with the site each happened on, and, while you
				sign in, the one-time values that tie the sign-in to it. Until you close the browser, it keeps the address
				of each open tab, so it can tell when you open, leave or close a page a trigger watches. None of this is sent
				to us: the extension reads the address of the pages you open only to compare it with your triggers, inside
				your browser.
			</p>
		</section>

		<section aria-labelledby="privacy-subprocessors" class="space-y-4">
			<h2 id="privacy-subprocessors">Who else handles your data</h2>
			<p>We share data only with the companies that help us run the service, and only what each one needs:</p>
			<ul>
				<li>
					<strong>{{ legalDetails.hostingProvider }}</strong> hosts the servers and the database that store
					everything listed above.
				</li>
				<li>
					<strong>Paddle</strong> is our reseller and Merchant of Record. It processes payments, invoices and
					refunds. When you open a checkout we send it your email address and your account number, and it receives
					the details you give there. When you delete an account that has opened a checkout, we ask Paddle
					whether a subscription is still running. Paddle's own privacy policy covers what it does with your
					details.
				</li>
				<li>
					<strong>Resend</strong> delivers the service's emails, so it receives your email address and the content
					of those emails.
				</li>
				<li>
					<strong>Cloudflare</strong> provides Turnstile, the bot check on the sign-up and password reset forms,
					which receives information about your browser and IP address when the check runs.
				</li>
			</ul>
			<p>
				If you choose to sign in with <strong>Google</strong> or <strong>Apple</strong>, that provider confirms who
				you are to us under its own privacy policy. Some of these companies process data outside your country; where
				that happens, they do so under the safeguards the law requires, such as standard contractual clauses.
			</p>
			<p>
				If you connect an <strong>AI assistant or another app</strong> to your account, we give it the data it asks
				for within what you allowed: your timer, entries, buckets, tags and goals, never your account settings. The
				company that runs the app handles that data under its own privacy policy. We send nothing to any assistant
				you have not connected.
			</p>
			<p>
				We do not sell your data or share it with anyone else, unless the law requires us to.
			</p>
		</section>

		<section aria-labelledby="privacy-retention" class="space-y-4">
			<h2 id="privacy-retention">How long we keep it</h2>
			<ul>
				<li>Your account and time-tracking data: for as long as your account exists.</li>
				<li>
					Import fingerprints: for as long as your account exists, including after you delete the entries they came
					from, so that a later import does not bring those entries back.
				</li>
				<li>
					Email verification, password reset and account deletion links: each stops working within six hours at
					most. The record of a link can stay stored after that, and is removed at the latest with your account.
				</li>
				<li>
					A requested email change, with the new address it names: until it is confirmed or cancelled, until you
					ask for another change or reset your password, and otherwise its link stops working after 24 hours. The
					record can stay stored after that, and is removed at the latest with your account.
				</li>
				<li>
					Backups: copies of deleted data can remain in our backups for up to {{ legalDetails.backupRetention }},
					after which they are overwritten.
				</li>
				<li>
					Security records: kept to protect the service. When you delete your account, the counts and records kept
					under your account or its email address are removed with it; records kept only under an IP address are
					not.
				</li>
				<li>
					Payment records: Paddle keeps its records of your purchases for as long as tax and accounting law
					requires.
				</li>
			</ul>
		</section>

		<section aria-labelledby="privacy-delete" class="space-y-4">
			<h2 id="privacy-delete">Deleting your account and data</h2>
			<p>
				You can delete your account yourself at any time on the website or in the iOS or Android app: sign in, open
				<strong>Settings</strong>, and use <strong>Delete Account</strong>, confirming with your password or, for an
				account without one, a code we email you. Deleting your account permanently removes your account and every item of
				data stored with it, at once and in one step. If Sign in with Apple is linked, we also ask Apple to end
				TimeHex's access to it, and tell you how to do that yourself if it could not be done. If you have a subscription that will renew, cancel it first,
				because deleting the account does not stop Paddle from charging you. We check with Paddle first, and if
				it can't be reached the deletion has to wait until it can. If you cannot sign in, email
				<a :href="`mailto:${legalDetails.supportEmail}`">{{ legalDetails.supportEmail }}</a> and we will confirm the
				request through the email address on the account before deleting anything.
			</p>
		</section>

		<section aria-labelledby="privacy-rights" class="space-y-4">
			<h2 id="privacy-rights">Your rights</h2>
			<p>
				You can see and correct your data in the app at any time, and read all of it through the API. Depending on
				where you live, you may also have the right to ask for a copy of your data, to have it corrected or deleted,
				to object to or restrict how we use it, and to complain to your data protection authority. To use any of
				these rights, email <a :href="`mailto:${legalDetails.supportEmail}`">{{ legalDetails.supportEmail }}</a>.
			</p>
		</section>

		<section aria-labelledby="privacy-children" class="space-y-4">
			<h2 id="privacy-children">Children</h2>
			<p>
				TimeHex is not meant for children under 13, and we do not knowingly collect data from them. If you believe a
				child has given us data, email us and we will delete it.
			</p>
		</section>

		<section aria-labelledby="privacy-changes" class="space-y-4">
			<h2 id="privacy-changes">Changes to this policy</h2>
			<p>
				The date at the top of this page shows when this policy last changed. If we make a significant change, we
				will tell account holders by email before it takes effect.
			</p>
		</section>

		<section aria-labelledby="privacy-contact" class="space-y-4">
			<h2 id="privacy-contact">Contact</h2>
			<p>
				Questions about privacy go to
				<a :href="`mailto:${legalDetails.supportEmail}`">{{ legalDetails.supportEmail }}</a>.
			</p>
		</section>
	</LegalPage>
</template>

<script lang="ts" setup>
// Public, like the other legal pages, and the privacy policy URL the App Store
// listing points at (#92). Keep it in step with what the app actually stores:
// shared/db/schema.ts, UserService.deleteAccount and the optional integrations
// in server/utils/integrations.ts. What the browser keeps is checked by
// test/legal/browserStorage.test.ts.
definePageMeta({
	layout: "auth",
});
</script>

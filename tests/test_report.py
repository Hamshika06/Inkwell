import unittest

from inkwell.report import build_report, company_name
from inkwell.stage1 import segment


def report(text):
    return build_report(segment(text))


def sale(text):
    return {c["id"]: c for c in report(text)["checks"]}["sale"]["state"]


class SaleTests(unittest.TestCase):
    def test_polarity(self):
        self.assertEqual(sale("We may sell your personal information to data brokers."), "found")
        self.assertEqual(sale("We do not sell your personal information."), "denied")
        self.assertEqual(sale("Your information will not be sold or rented to anyone."), "denied")
        self.assertEqual(sale("No information will be sold to any other companies or organizations."), "denied")
        self.assertEqual(sale("Our vendors are not authorized to sell your data."), "denied")

    def test_exceptions(self):
        self.assertEqual(sale("We do not sell your data except to our marketing partners."), "found")
        self.assertEqual(sale("We do not sell your data except to our payment processor."), "denied")
        self.assertEqual(sale("We will not sell your information without your express permission."), "consent")
        self.assertEqual(sale("Except as described in this policy, we do not sell your personal information."), "exceptions")

    def test_business_transfers_are_not_sales(self):
        text = "If we are involved in a merger or acquisition, your information may be among the transferred assets."
        self.assertEqual(sale(text), "transfer")
        both = "We do not sell your personal information.\n\n" + text
        self.assertEqual(sale(both), "denied")

    def test_opt_out_link_names_are_not_denials(self):
        self.assertEqual(sale('Click "Do Not Sell My Personal Information" in the footer.'), "missing")

    def test_products_are_not_personal_data(self):
        self.assertEqual(sale("We do not sell products for purchase by children."), "missing")


def state(text, check_id):
    return {c["id"]: c for c in report(text)["checks"]}[check_id]["state"]


class TestSetFixTests(unittest.TestCase):
    """Rules fixed after scoring the card on the 40-policy test set (report 1.2.0)."""

    def test_sale_narrow_denials_are_not_a_general_no(self):
        self.assertEqual(sale("We will never sell your phone number to anyone for marketing texts."), "missing")
        self.assertEqual(sale("We do not knowingly sell the personal information of consumers under 16."), "missing")
        self.assertEqual(sale("We do not sell your personal information."), "denied")

    def test_sale_hedged_denial_loses_to_a_yes(self):
        text = ("We do not sell your personal information for money.\n\n"
                "Some of these disclosures may be considered a “sale” under state privacy laws.")
        self.assertEqual(sale(text), "found")
        self.assertEqual(sale("Sharing with ad partners may qualify as the sale of personal data under certain laws."), "found")

    def test_sale_wording_that_is_not_a_yes(self):
        self.assertEqual(sale("Our business is funded by subscriptions, not based on selling your personal information."), "denied")
        self.assertEqual(sale("If you sell items through the marketplace, you must give us your tax information."), "missing")
        self.assertEqual(sale("We do not “sell,” or “share” personal information."), "denied")
        self.assertEqual(sale("Click the “Do Not Sell/Share My Personal Information” link to opt out."), "missing")

    def test_retention_deleting_is_not_keeping(self):
        self.assertEqual(state("When you close your account we permanently delete your data.", "retention"), "missing")
        self.assertEqual(state("Once both people delete a message, it is gone forever and we no longer keep it.", "retention"), "missing")
        self.assertEqual(state("We keep your messages indefinitely.", "retention"), "forever")
        self.assertEqual(state("We store this data for an indefinite period of time.", "retention"), "forever")

    def test_changes_posted_only_counts_as_not_told(self):
        self.assertEqual(state("We may update this privacy policy from time to time and will revise the date at the top.", "changes"), "silent")
        self.assertEqual(state("If we make material changes to this policy, we may provide additional notice where required by law.", "changes"), "silent")
        self.assertEqual(state("If we make material changes to this policy, we will notify you by email.", "changes"), "notify")
        self.assertEqual(state("Important changes to this policy will be notified to you in the app.", "changes"), "notify")
        self.assertEqual(state("Contact us with questions.", "changes"), "missing")


class SmallCompanyFixTests(unittest.TestCase):
    """Wording from small-company and template policies (report 1.3.0)."""

    def test_sale(self):
        self.assertEqual(sale("We make money by selling software, not by mining your personal information."), "missing")
        self.assertEqual(sale("There is no need or reason to sell, rent or give away any of your data."), "denied")
        self.assertEqual(sale("This table shows whether we disclose, sell, or share that information to third parties."), "missing")

    def test_delete(self):
        self.assertEqual(state("If you choose to delete your account, all your data will be removed.", "delete"), "found")
        self.assertEqual(state("To request removal of your personal information, email us.", "delete"), "found")
        self.assertEqual(state("You may ask us to delete your data, but we cannot delete data we are legally required to keep.", "delete"), "found")
        self.assertEqual(state("We cannot delete your posts once they are shared.", "delete"), "denied")

    def test_location_and_optout(self):
        self.assertEqual(state("We collect your browser type, operating system and country.", "location"), "found")
        self.assertEqual(state("Your data may be transferred to another country.", "location"), "missing")
        self.assertEqual(state("You may object at any time to the processing of your data.", "optout"), "found")
        self.assertEqual(state("You can disable this tracking on the settings page.", "optout"), "found")

    def test_changes(self):
        self.assertEqual(state("This privacy policy may be updated and a new version will be published on our website.", "changes"), "silent")
        self.assertEqual(state("We may change this privacy policy. We will notify you of any changes.", "changes"), "notify")
        self.assertEqual(state("If the policy changes in a significant way, we will provide a notice on our website.", "changes"), "notify")
        self.assertEqual(state("If we change this policy, we will take appropriate measures to inform you.", "changes"), "silent")

    def test_retention_ignores_ages_and_cookies(self):
        self.assertEqual(state("We delete data from users under 18 years of age.", "retention"), "missing")
        self.assertEqual(state("The cart cookie is persistent for 2 weeks and stores your session.", "retention"), "missing")
        self.assertEqual(state("How long we retain your data depends on different factors.", "retention"), "vague")
        self.assertEqual(state("We keep invoices for 7 years.", "retention"), "limit")


class PlanTests(unittest.TestCase):
    TEXT = ("Acme Privacy Policy\n\nWe share your information with advertising partners for targeted ads.\n\n"
            "We collect your precise location.\n\nYou can opt out at https://acme.example/choices.\n\n"
            "To delete your data, email privacy@acme.example.")

    def test_concerns_and_steps(self):
        r = report(self.TEXT)
        self.assertEqual(r["company"], "Acme")
        applies = {c["id"]: c["applies"] for c in r["checks"]}
        self.assertEqual((applies["ads"], applies["sharing"], applies["location"], applies["sale"]), (True, True, True, None))
        steps = {s["id"]: s for s in r["steps"]}
        self.assertIn("request_delete", steps)
        self.assertIn("request_optout", steps)  # Ads and sharing apply.
        self.assertEqual(steps["request_delete"]["to"], "privacy@acme.example")
        self.assertEqual(steps["tip_location"]["source"], "general")
        links = [s for s in r["steps"] if s["kind"] == "optout_link"]
        self.assertEqual([s["target"]["value"] for s in links], ["https://acme.example/choices"])
        concerns = {c["id"]: c for c in r["concerns"]}
        self.assertEqual(set(concerns), {"ads", "sharing", "location"})
        self.assertTrue(all(c["fixable"] for c in concerns.values()))
        self.assertIn(links[0]["id"], concerns["ads"]["steps"])

    def test_nothing_to_switch_off(self):
        r = report("We may change this policy at any time without notice.")
        concerns = {c["id"]: c for c in r["concerns"]}
        self.assertEqual(list(concerns), ["changes"])
        self.assertFalse(concerns["changes"]["fixable"])
        self.assertEqual(r["steps"], [])

    def test_company_name(self):
        names = ["Walgreens Online Privacy Policy", "Privacy Notice", "Meta Privacy Policy – How Meta collects",
                 "Pigeonpost Privacy Policy (fictional sample)", "Google's Privacy Policy", None]
        self.assertEqual([company_name(n) for n in names], ["Walgreens", None, "Meta", "Pigeonpost", "Google", None])


if __name__ == "__main__":
    unittest.main()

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

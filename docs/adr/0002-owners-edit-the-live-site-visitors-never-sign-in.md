# Owners edit the live site; visitors never sign in

The original plan kept editing local-only (edit on a laptop, commit, redeploy). We now put Edit mode on the live site: signing in with Google is allowed only for an allow-list of Owners, and signing in means entering Edit mode. Visitors never sign in and have no accounts; buying, when it comes, uses a Stripe Payment Link, which needs none. Customer accounts would be a separate feature with its own decision. The auth library, sessions and allow-list storage are decided in a dedicated session.

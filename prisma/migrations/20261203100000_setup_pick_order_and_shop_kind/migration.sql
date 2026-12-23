-- AlterTable
-- SU-Map: "A workspace that runs several verticals gets several tracks, in the
-- order the owner picks." Start's flow writes the position; the plan and the
-- hub read it back.
ALTER TABLE "CompanyVertical" ADD COLUMN     "position" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
-- SU-Retail-1: the kind the owner picked ("Grocery", "Hardware", …). The licence
-- class is businessType (a bottle store is LIQUOR); this echoes the board's own
-- word back, so the setup aside and the Home card can draw it.
ALTER TABLE "RetailShopProfile" ADD COLUMN     "shopKind" TEXT;
#import "interfaces/StyleHeaders.h"

// Vendored: Apple Notes' "Dashed List", stored as <ul data-type="dash">.
// Everything but the type and the marker comes from UnorderedListStyle; the
// marker is what tells the two apart in NSTextList chains (HtmlParser,
// ListStyleBase, LayoutManagerExtension).
@implementation DashedListStyle

+ (StyleType)getType {
  return DashedList;
}

- (NSString *)getValue {
  return @"EnrichedDashedList";
}

@end

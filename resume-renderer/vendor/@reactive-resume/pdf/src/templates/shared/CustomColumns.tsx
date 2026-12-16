import type { TemplatePageProps } from "../../document";
import { View } from "#react-pdf-renderer";
import { useRender } from "../../context";
import { useRenderedSectionIds } from "../../semantic/context";
import { filterSections } from "./filtering";
import { getTemplateMetrics } from "./metrics";
import { SemanticRegionView } from "./primitives";
import { Section } from "./sections";

// Single-column templates retain their original header, typography and section styles.
export function CustomColumns({page, pageNodeKey}: Pick<TemplatePageProps, "page"> & {pageNodeKey: string}) {
	const data = useRender();
	const metrics = getTemplateMetrics(data.metadata.page);
	const main = useRenderedSectionIds(pageNodeKey, filterSections(page.main, data));
	const sidebar = useRenderedSectionIds(pageNodeKey, filterSections(page.sidebar, data));
	return (
		<View style={{flexDirection: "row", columnGap: metrics.columnGap}}>
			<View style={{flex: 1}}>
				<SemanticRegionView region="main" style={{rowGap: metrics.sectionGap}}>
					{main.map(section => <Section key={section} section={section} placement="main" />)}
				</SemanticRegionView>
			</View>
			<View style={{width: "35%"}}>
				<SemanticRegionView region="sidebar" style={{rowGap: metrics.sectionGap}}>
					{sidebar.map(section => <Section key={section} section={section} placement="sidebar" />)}
				</SemanticRegionView>
			</View>
		</View>
	);
}

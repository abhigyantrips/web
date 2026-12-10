const MONTH_COLORS = {
	LIGHT: [
		"#B64A53",
		"#9B6230",
		"#8A6A13",
		"#5F7F37",
		"#2F7D86",
		"#2D6FA7",
		"#315FB8",
		"#5B52B4",
		"#8E4BA4",
		"#A84F83",
		"#A34B4B",
		"#8C3F37",
	],
	DARK: [
		"#E06C75",
		"#D19A66",
		"#E5C07B",
		"#98C379",
		"#56B6C2",
		"#61AFEF",
		"#528BFF",
		"#8B7FE9",
		"#C678DD",
		"#E06CB0",
		"#D16969",
		"#BE5046",
	],
} as const;

export function getMonthColor(date: Date) {
	const month = date.getMonth();
	return {
		light: MONTH_COLORS.LIGHT[month],
		dark: MONTH_COLORS.DARK[month],
	};
}

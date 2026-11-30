import unittest
from import_mobifliks_luganda import parse_name, parse_listing, extract_download, merge_catalog


class LugandaImportTests(unittest.TestCase):
    def test_older_luganda_names_and_unnamed_translations(self):
        for name in ['The BFG (2016 - VJ Junior - Luganda)', 'The BFG (2016 - Luganda VJ Junior)', 'The BFG (2016 - Luganda - VJ Junior)']:
            self.assertEqual(parse_name(name), {'title': 'The BFG', 'year': 2016, 'vj': 'VJ Junior'})
        self.assertEqual(parse_name('Rampage (2018 - Luganda)'), {'title': 'Rampage', 'year': 2018, 'vj': 'Luganda Translated'})
        self.assertIsNone(parse_name('Skyscraper (Luganda - ICE.P)'))
        self.assertEqual(parse_name('Black hunting (VJ Muba - 2023 - Luganda)'), {'title': 'Black hunting', 'year': 2023, 'vj': 'VJ Muba'})
        self.assertEqual(parse_name('Wonderwell (2023 - VJ Soul - Luganda'), {'title': 'Wonderwell', 'year': 2023, 'vj': 'VJ Soul'})
        self.assertEqual(parse_name('The Ash Lad (2019 - VJ )'), {'title': 'The Ash Lad', 'year': 2019, 'vj': 'Luganda Translated'})

    def test_only_category_four_main_grid_ids(self):
        html = '''<section><a href="downloadvideo.php?vid_id=1&cat_id=4">Featured</a></section>
        <section class="section background-white">
        <a href="downloadvideo.php?vid_id=9147&cat_id=4&vid_name=The BFG (2016 - VJ Junior - Luganda)">BFG</a>
        <a href="downloadvideo.php?vid_id=9147&cat_id=4&vid_name=The BFG (2016 - VJ Junior - Luganda)">Image</a>
        <a href="downloadvideo.php?vid_id=2&cat_id=5">Other category</a></section>
        <a href="?page=2&cat_id=4">Next</a>'''
        rows, next_page = parse_listing(html, 1)
        self.assertEqual([r['vid_id'] for r in rows], [9147])
        self.assertEqual(rows[0]['title'], 'The BFG')
        self.assertEqual(next_page, 2)

    def test_last_page_without_next_stops(self):
        rows, next_page = parse_listing('<section class="section background-white"></section><a href="?page=71&cat_id=4">Prev</a>', 72)
        self.assertEqual(rows, [])
        self.assertIsNone(next_page)

    def test_missing_grid_is_not_end_of_catalog(self):
        with self.assertRaises(ValueError):
            parse_listing('<html>Temporary error</html>', 1)

    def test_exact_download_filename_not_guessed(self):
        url = extract_download('<a href="https://mobifliks.info/downloadmp4.php?file=luganda/The%20BFG%20by%20Vj%20Junior%20-%20Mobifliks.com.mp4">Download</a>')
        self.assertEqual(url, 'https://mobifliks.info/downloadmp4.php?file=luganda/The%20BFG%20by%20Vj%20Junior%20-%20Mobifliks.com.mp4')

    def test_merge_preserves_existing_and_distinct_parts(self):
        existing = [{'title': 'Old', 'year': 2001, 'vj': 'VJ Emmy', 'href': 'https://mobifliks.info/downloadmp4.php?file=luganda/Old.mp4'}]
        row = {'title': 'New', 'year': 2026, 'vj': 'VJ Junior', 'status': 'resolved', 'href': 'https://mobifliks.info/downloadmp4.php?file=luganda/New%20Part1.mp4'}
        part = row | {'href': 'https://mobifliks.info/downloadmp4.php?file=luganda/New%20Part2.mp4'}
        merged, count = merge_catalog(existing, [row, dict(row), part, row | {'status': 'no_download_link'}])
        self.assertEqual(count, 2)
        self.assertEqual(merged[0], existing[0])
        self.assertEqual(len(merged), 3)


if __name__ == '__main__':
    unittest.main()
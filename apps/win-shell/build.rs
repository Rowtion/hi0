fn main() {
    #[cfg(windows)]
    {
        let mut res = winres::WindowsResource::new();
        res.set_icon("resources/AppIcon.ico");
        res.set("ProductName", "Hi0 Computer");
        res.set("FileDescription", "Hi0 Universal Agent App Runtime");
        res.set("LegalCopyright", "Apache-2.0");
        res.set_manifest_file("resources/Hi0.exe.manifest");
        if let Err(err) = res.compile() {
            panic!("Failed to compile Windows resources: {err}");
        }
    }
}

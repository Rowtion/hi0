fn main() {
    #[cfg(windows)]
    {
        let mut res = winres::WindowsResource::new();
        res.set_icon("../win-shell/resources/AppIcon.ico");
        res.set("ProductName", "Hi0 Computer Setup");
        res.set("FileDescription", "Hi0 Computer Installer");
        res.set("LegalCopyright", "Apache-2.0");
        res.set_manifest_file("resources/Hi0Setup.exe.manifest");
        if let Err(err) = res.compile() {
            panic!("Failed to compile Windows installer resources: {err}");
        }
    }
}
